// Local server of the production editor: the editor page, the robla and Symbiote modules it imports, the files of
// the character folders it was started on and the production commands. It listens on the loopback interface only,
// and the browser never names a path: the folders are fixed when the server starts. Each folder is a workspace with
// its own routes under `/w/<id>/` (the first one also without the prefix), its own command endpoint and writer lock.
// Commands go through the command endpoint (editor-endpoint.js); they are POST requests with a JSON body from the
// editor's own origin, so another site the browser has open cannot send them. Agents outside the browser connect to
// `/mcp` (editor-mcp.js) with the bearer token the server makes at start; the page listens on `/relay/` for the
// interface tools they call and for writes made outside it (editor-relay.js). Every accepted write is told to both: the
// open pages and the agents' MCP event streams. A folder with a scene.json, or one named as a scene, is a scene
// workspace (scene-endpoint.js) whose files are served under `/w/<id>/scene/`; every other folder is a character.

import { randomBytes } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { userInfo } from 'node:os';
import { createRequire } from 'node:module';
import { basename, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { STAGES } from './catalog.js';
import { LIVE_AVATAR, LIVE_OVERRIDES } from './commands.js';
import { announceEditor } from './editor-discovery.js';
import { ACTOR_HEADER, createCommandEndpoint } from './editor-endpoint.js';
import { createMcpHandler } from './editor-mcp.js';
import { createEditorRelay } from './editor-relay.js';
import { createKnowledgeReader } from './knowledge.js';
import { BASE_VOICE_DIR } from './phrases.js';
import { SCENE_FILE } from './scene-check.js';
import { createSceneEndpoint } from './scene-endpoint.js';

const ROBLA_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const EDITOR_DIR = fileURLToPath(new URL('./editor/', import.meta.url));
const ROBLA_VERSION = JSON.parse(readFileSync(join(ROBLA_ROOT, 'package.json'), 'utf8')).version;

/** Packages the editor page imports by name, mapped to `/modules/<name>/` by its import map. */
const BROWSER_PACKAGES = [
  '@symbiotejs/symbiote',
  'symbiote-ui',
];

/** A served SVG is a document in its own right: it runs no script and loads nothing from outside. */
const EXTRA_HEADERS = {
  '.svg': {
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  },
};

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.bin': 'application/octet-stream',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.opus': 'audio/ogg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
};

/**
 * A file under `root`, or null when `relativePath` escapes it or names nothing.
 *
 * @param {string} root
 * @param {string} relativePath URL-decoded path inside root
 */
export function resolveInside(root, relativePath) {
  let base = resolve(root);
  let target = resolve(base, `.${sep}${relativePath}`);
  if (target !== base && !target.startsWith(`${base}${sep}`)) return null;
  if (!existsSync(target) || !statSync(target).isFile()) return null;
  return target;
}

/**
 * @param {string} name
 */
function packageRoot(name) {
  let require = createRequire(join(ROBLA_ROOT, 'package.json'));
  let found = (require.resolve.paths(name) ?? []).find((folder) => existsSync(join(folder, name, 'package.json')));
  return found ? join(found, name) : null;
}

/**
 * Workspace ids: the folder names, made unique with a number.
 *
 * @param {string[]} folders
 */
function workspaceIds(folders) {
  let taken = new Set();
  return folders.map((folder) => {
    let name = basename(folder).replace(/[^\w.-]+/g, '-') || 'character';
    let id = name;
    for (let count = 2; taken.has(id); count += 1) id = `${name}-${count}`;
    taken.add(id);
    return id;
  });
}

/**
 * @param {string | string[]} folders the character folders, each a workspace (a tab of the editor); one with a
 *   scene.json is a scene folder
 * @param {Object} [options]
 * @param {string[]} [options.scenes] more scene folders, which may have no scene.json yet
 * @param {string} [options.catalogFolder]
 * @param {string} [options.person] the name a person's decisions are recorded with
 * @param {string} [options.token] the MCP bearer token (default: a new random one)
 * @param {string} [options.teamMemory] a local folder of Team Memory documents by their paths, for the skill text the
 *   guide cites
 * @param {string} [options.teamMemoryEntry] the Team Memory entry point the guide names when it has no local copy
 * @returns {((request: import('node:http').IncomingMessage, response: import('node:http').ServerResponse) => Promise<void>)
 *   & { release: () => void, closePages: () => void, token: string }} `release` gives up the folders' writer locks;
 *   `closePages` ends the open pages' and agents' event streams
 */
export function createEditorHandler(folders, options = {}) {
  let named = [folders].flat().map((folder) => resolve(folder));
  let roots = [
    ...named,
    ...(options.scenes ?? []).map((folder) => resolve(folder)),
  ];
  let ids = workspaceIds(roots);
  let characters = () => workspaces.filter((entry) => entry.kind === 'character').map(({ id, folder }) => ({
    id,
    folder,
  }));
  let workspaces = roots.map((folder, index) => {
    let kind = index >= named.length || existsSync(join(folder, SCENE_FILE)) ? 'scene' : 'character';
    return {
      id: ids[index],
      folder,
      kind,
      endpoint: kind === 'scene' ? createSceneEndpoint(folder, { characters, person: options.person ?? userInfo().username }) : createCommandEndpoint(folder, options),
    };
  });
  let packages = Object.fromEntries(BROWSER_PACKAGES.map((name) => [name, packageRoot(name)]));
  let token = options.token ?? randomBytes(24).toString('hex');
  let relay = createEditorRelay();
  /**
   * @param {string} workspace
   * @param {string} revision
   * @param {import('./editor-mcp.js').WorkspaceChange} change
   */
  let changed = (workspace, revision, change) => {
    relay.changed(workspace, revision, change);
    handleMcp.changed(workspace, revision, change);
  };
  let handleMcp = createMcpHandler(workspaces, {
    token,
    relay,
    onWrite: changed,
    version: ROBLA_VERSION,
    knowledge: createKnowledgeReader({
      teamMemory: options.teamMemory,
      teamMemoryEntry: options.teamMemoryEntry,
    }),
  });

  /**
   * The workspace a path names and the path inside it: `/w/<id>/...`, or the first workspace.
   *
   * @param {string} pathname
   */
  let route = (pathname) => {
    let match = /^\/w\/([^/]+)(\/.*)$/.exec(pathname);
    let workspace = match ? workspaces.find((entry) => entry.id === match[1]) : workspaces[0];
    return workspace ? {
      workspace,
      base: match ? `/w/${workspace.id}/` : '/',
      inner: match ? match[2] : pathname,
    } : null;
  };

  /**
   * @param {string} pathname
   */
  let staticFile = (pathname) => {
    if (pathname === '/') return join(EDITOR_DIR, 'index.html');
    if (pathname.startsWith('/robla/')) {
      let inner = pathname.slice('/robla/'.length);
      return inner.startsWith('src/') || inner.startsWith(`${BASE_VOICE_DIR}/`) ? resolveInside(ROBLA_ROOT, inner) : null;
    }
    if (pathname.startsWith('/modules/')) {
      let rest = pathname.slice('/modules/'.length);
      let name = BROWSER_PACKAGES.find((entry) => rest.startsWith(`${entry}/`));
      return name && packages[name] ? resolveInside(packages[name], rest.slice(name.length + 1)) : null;
    }
    let target = route(pathname);
    let files = target && (target.workspace.kind === 'scene' ? '/scene/' : '/character/');
    if (files && target.inner.startsWith(files)) return resolveInside(target.workspace.folder, target.inner.slice(files.length));
    return null;
  };

  /**
   * What the page needs to open a workspace: its kind, its live avatar (a character) or where its files are served (a
   * scene), the writer, the commands, the stage titles and every workspace.
   *
   * @param {typeof workspaces[number]} workspace
   * @param {string} base
   */
  let info = (workspace, base) => ({
    id: workspace.id,
    kind: workspace.kind,
    ...(workspace.kind === 'scene' ? {
      files: `${base}scene/`,
    } : {
      liveAvatar: resolveInside(workspace.folder, LIVE_AVATAR) ? `${base}character/${LIVE_AVATAR}` : null,
      liveOverrides: resolveInside(workspace.folder, LIVE_OVERRIDES) ? `${base}character/${LIVE_OVERRIDES}` : null,
    }),
    ...workspace.endpoint.writer(),
    commands: workspace.endpoint.commands(),
    stages: STAGES,
    workspaces: workspaces.map((entry) => ({
      id: entry.id,
      kind: entry.kind,
      name: basename(entry.folder),
      folder: entry.folder,
      base: `/w/${entry.id}/`,
    })),
  });

  /**
   * @param {import('node:http').IncomingMessage} request
   * @param {import('node:http').ServerResponse} response
   */
  let handler = async (request, response) => {
    let url = new URL(request.url ?? '/', 'http://127.0.0.1');
    let pathname = decodeURIComponent(url.pathname);
    if (pathname === '/health') {
      send(response, 200, {
        app: 'robla-editor',
        version: ROBLA_VERSION,
        pid: process.pid,
      });
      return;
    }
    if (pathname === '/mcp') {
      await handleMcp(request, response);
      return;
    }
    if (pathname.startsWith('/relay/')) {
      if (!pageOrigin(request)) send(response, 403, { error: 'the relay is for the editor page' });
      else await relay.handle(pathname, request, response);
      return;
    }
    let target = route(pathname);
    if (target?.inner.startsWith('/api/')) {
      let { workspace } = target;
      await runCommand(workspace.endpoint, target.inner.slice('/api/'.length), request, response, (revision, change) => changed(workspace.id, revision, change));
      return;
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      send(response, 405, { error: 'method not allowed' });
      return;
    }
    if (target?.inner === '/editor.json') {
      send(response, 200, info(target.workspace, target.base));
      return;
    }
    let file = staticFile(pathname);
    if (!file) {
      send(response, 404, { error: 'not found' });
      return;
    }
    let type = extname(file).toLowerCase();
    response.writeHead(200, {
      'content-type': CONTENT_TYPES[type] ?? 'application/octet-stream',
      'cache-control': 'no-store',
      ...EXTRA_HEADERS[type],
    });
    if (request.method === 'HEAD') {
      response.end();
      return;
    }
    createReadStream(file).pipe(response);
  };
  return Object.assign(handler, {
    release: () => workspaces.forEach((workspace) => workspace.endpoint.release()),
    closePages: () => {
      relay.close();
      handleMcp.close();
    },
    token,
  });
}

/**
 * Whether a request comes from the editor page itself: sent to the loopback host the server listens on, from that
 * origin when the browser names one.
 *
 * @param {import('node:http').IncomingMessage} request
 */
function pageOrigin(request) {
  let host = request.headers.host ?? '';
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(host)) return false;
  let origin = request.headers.origin;
  return !origin || origin === `http://${host}`;
}

/**
 * Whether a command request comes from the editor page itself, with a JSON body.
 *
 * @param {import('node:http').IncomingMessage} request
 */
function sameOrigin(request) {
  return pageOrigin(request) && String(request.headers['content-type'] ?? '').startsWith('application/json');
}

/**
 * @param {ReturnType<typeof createCommandEndpoint> | ReturnType<typeof createSceneEndpoint>} endpoint
 * @param {string} name
 * @param {import('node:http').IncomingMessage} request
 * @param {import('node:http').ServerResponse} response
 * @param {(revision: string, change: import('./editor-mcp.js').WorkspaceChange) => void} changed called after an
 *   accepted write
 */
async function runCommand(endpoint, name, request, response, changed) {
  if (request.method !== 'POST') {
    send(response, 405, { error: 'commands are POST requests' });
    return;
  }
  if (!sameOrigin(request)) {
    send(response, 403, { error: 'commands come from the editor page: a JSON POST from its own origin' });
    return;
  }
  let body = '';
  for await (let chunk of request) body += chunk;
  let input;
  try {
    input = body ? JSON.parse(body) : {};
  } catch (error) {
    send(response, 400, { error: `the body is not JSON: ${error.message}` });
    return;
  }
  let actor = request.headers[ACTOR_HEADER] === 'person' ? 'person' : 'agent';
  let { status, body: result } = endpoint.run(name, input, {
    actor,
    revision: request.headers['if-match'] ?? null,
  });
  send(response, status, result);
  if (status === 200 && endpoint.writes(name)) {
    changed(String(result.revision), {
      by: actor,
      command: name,
    });
  }
}

/**
 * @param {import('node:http').ServerResponse} response
 * @param {number} status
 * @param {unknown} body
 */
function send(response, status, body) {
  response.writeHead(status, {
    'content-type': CONTENT_TYPES['.json'],
    'cache-control': 'no-store',
  });
  response.end(JSON.stringify(body));
}

/**
 * Serve the editor for one or more character folders on 127.0.0.1.
 *
 * @param {string | string[]} folders
 * @param {Object} [options]
 * @param {string[]} [options.scenes] scene folders, which may have no scene.json yet
 * @param {number} [options.port] 0 picks a free port
 * @param {string} [options.catalogFolder]
 * @param {string} [options.person]
 * @param {string} [options.token]
 * @param {string} [options.teamMemory]
 * @param {string} [options.teamMemoryEntry]
 * @param {boolean} [options.announce] write the discovery file agents find the editor by (editor-discovery.js)
 * @param {boolean} [options.fallback] when `port` is taken, listen on a free port instead of failing
 * @returns {Promise<{ server: import('node:http').Server, url: string, mcpUrl: string, token: string,
 *   preferredPort: boolean }>} closing the server releases the writer locks
 */
export function startEditorServer(folders, { port = 0, announce = false, fallback = true, ...options } = {}) {
  let handler = createEditorHandler(folders, options);
  let server = createServer(handler);
  let forget = () => {};
  server.on('close', () => {
    handler.release();
    forget();
  });
  // The pages' event streams never go idle, so they are ended before the server waits for its connections.
  let close = server.close.bind(server);
  server.close = (callback) => {
    handler.closePages();
    return close(callback);
  };
  return new Promise((done, fail) => {
    let listen = (wanted) => server.listen(wanted, '127.0.0.1');
    server.on('error', (error) => {
      // Another program holds the preferred port: take a free one; agents find it through the discovery file.
      if (error.code === 'EADDRINUSE' && port !== 0 && fallback) {
        fallback = false;
        listen(0);
        return;
      }
      handler.release();
      fail(error);
    });
    server.once('listening', () => {
      let address = server.address();
      let actualPort = typeof address === 'object' && address ? address.port : port;
      let url = `http://127.0.0.1:${actualPort}/`;
      let mcpUrl = `${url}mcp`;
      if (announce) {
        forget = announceEditor({
          url,
          mcpUrl,
          folders: [
            ...[folders].flat(),
            ...(options.scenes ?? []),
          ].map((folder) => resolve(folder)),
        });
      }
      done({
        server,
        url,
        mcpUrl,
        token: handler.token,
        preferredPort: actualPort === port,
      });
    });
    listen(port);
  });
}
