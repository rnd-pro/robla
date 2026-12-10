// Local server of the production editor: the editor page, the robla and Symbiote modules it imports, the files of
// one character folder and the production commands. It listens on the loopback interface only, and the browser never
// names a path: the character folder is fixed when the server starts. Commands go through the command endpoint
// (editor-endpoint.js); they are POST requests with a JSON body from the editor's own origin, so another site the
// browser has open cannot send them.

import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { LIVE_AVATAR, LIVE_OVERRIDES } from './commands.js';
import { ACTOR_HEADER, createCommandEndpoint } from './editor-endpoint.js';

const ROBLA_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const EDITOR_DIR = fileURLToPath(new URL('./editor/', import.meta.url));

/** Packages the editor page imports by name, mapped to `/modules/<name>/` by its import map. */
const BROWSER_PACKAGES = [
  '@symbiotejs/symbiote',
  'symbiote-ui',
];

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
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
 * @param {string} folder the character folder
 * @param {Object} [options]
 * @param {string} [options.catalogFolder]
 * @param {string} [options.person] the name a person's decisions are recorded with
 * @returns {((request: import('node:http').IncomingMessage, response: import('node:http').ServerResponse) => Promise<void>)
 *   & { release: () => void }} `release` gives up the folder's writer lock
 */
export function createEditorHandler(folder, options = {}) {
  let endpoint = createCommandEndpoint(resolve(folder), options);
  let packages = Object.fromEntries(BROWSER_PACKAGES.map((name) => [name, packageRoot(name)]));
  let roots = {
    '/robla/': ROBLA_ROOT,
    '/character/': resolve(folder),
  };

  /**
   * @param {string} pathname
   */
  let staticFile = (pathname) => {
    if (pathname === '/') return join(EDITOR_DIR, 'index.html');
    if (pathname.startsWith('/robla/')) {
      let inner = pathname.slice('/robla/'.length);
      return inner.startsWith('src/') ? resolveInside(roots['/robla/'], inner) : null;
    }
    if (pathname.startsWith('/character/')) return resolveInside(roots['/character/'], pathname.slice('/character/'.length));
    if (pathname.startsWith('/modules/')) {
      let rest = pathname.slice('/modules/'.length);
      let name = BROWSER_PACKAGES.find((entry) => rest.startsWith(`${entry}/`));
      return name && packages[name] ? resolveInside(packages[name], rest.slice(name.length + 1)) : null;
    }
    return null;
  };

  /**
   * @param {import('node:http').IncomingMessage} request
   * @param {import('node:http').ServerResponse} response
   */
  let handler = async (request, response) => {
    let url = new URL(request.url ?? '/', 'http://127.0.0.1');
    let pathname = decodeURIComponent(url.pathname);
    if (pathname.startsWith('/api/')) {
      await runCommand(endpoint, pathname.slice('/api/'.length), request, response);
      return;
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      send(response, 405, { error: 'method not allowed' });
      return;
    }
    if (pathname === '/editor.json') {
      send(response, 200, {
        liveAvatar: resolveInside(roots['/character/'], LIVE_AVATAR) ? `/character/${LIVE_AVATAR}` : null,
        liveOverrides: resolveInside(roots['/character/'], LIVE_OVERRIDES) ? `/character/${LIVE_OVERRIDES}` : null,
        ...endpoint.writer(),
        commands: endpoint.commands(),
      });
      return;
    }
    let file = staticFile(pathname);
    if (!file) {
      send(response, 404, { error: 'not found' });
      return;
    }
    response.writeHead(200, {
      'content-type': CONTENT_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'cache-control': 'no-store',
    });
    if (request.method === 'HEAD') {
      response.end();
      return;
    }
    createReadStream(file).pipe(response);
  };
  return Object.assign(handler, {
    release: endpoint.release,
  });
}

/**
 * Whether a command request comes from the editor page itself: a JSON body, sent to the loopback host the server
 * listens on, from that origin when the browser names one.
 *
 * @param {import('node:http').IncomingMessage} request
 */
function sameOrigin(request) {
  let host = request.headers.host ?? '';
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(host)) return false;
  let origin = request.headers.origin;
  if (origin && origin !== `http://${host}`) return false;
  return String(request.headers['content-type'] ?? '').startsWith('application/json');
}

/**
 * @param {ReturnType<typeof createCommandEndpoint>} endpoint
 * @param {string} name
 * @param {import('node:http').IncomingMessage} request
 * @param {import('node:http').ServerResponse} response
 */
async function runCommand(endpoint, name, request, response) {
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
  let { status, body: result } = endpoint.run(name, input, {
    actor: request.headers[ACTOR_HEADER] === 'person' ? 'person' : 'agent',
    revision: request.headers['if-match'] ?? null,
  });
  send(response, status, result);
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
 * Serve the editor for one character folder on 127.0.0.1.
 *
 * @param {string} folder
 * @param {Object} [options]
 * @param {number} [options.port] 0 picks a free port
 * @param {string} [options.catalogFolder]
 * @param {string} [options.person]
 * @returns {Promise<{ server: import('node:http').Server, url: string }>} closing the server releases the writer lock
 */
export function startEditorServer(folder, { port = 0, ...options } = {}) {
  let handler = createEditorHandler(folder, options);
  let server = createServer(handler);
  server.on('close', handler.release);
  return new Promise((done, fail) => {
    server.once('error', (error) => {
      handler.release();
      fail(error);
    });
    server.listen(port, '127.0.0.1', () => {
      let address = server.address();
      let actualPort = typeof address === 'object' && address ? address.port : port;
      done({
        server,
        url: `http://127.0.0.1:${actualPort}/`,
      });
    });
  });
}
