// Local server of the production editor: the editor page, the robla and Symbiote modules it imports, the files of
// one character folder and the production commands. It listens on the loopback interface only, and the browser never
// names a path: the character folder is fixed when the server starts. It runs read commands only; the inspector
// exports overrides as a download, and writes come with M3.

import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createProductionCommands, LIVE_AVATAR, LIVE_OVERRIDES } from './commands.js';

const ROBLA_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const EDITOR_DIR = fileURLToPath(new URL('./editor/', import.meta.url));

/** Packages the editor page imports by name, mapped to `/modules/<name>/` by its import map. */
const BROWSER_PACKAGES = [
  '@symbiotejs/symbiote',
  'symbiote-ui',
];

/** Commands the viewer may run; each gets the character folder from the server, never from the page. */
export const READ_COMMANDS = new Set([
  'workspace.get',
  'stage.suggest',
  'snapshot.compare',
  'catalog.search',
  'catalog.get',
  'effect.list',
  'effect.describe',
  'overrides.check',
]);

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
 */
export function createEditorHandler(folder, options = {}) {
  let production = createProductionCommands(options);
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
  return async (request, response) => {
    let url = new URL(request.url ?? '/', 'http://127.0.0.1');
    let pathname = decodeURIComponent(url.pathname);
    if (pathname.startsWith('/api/')) {
      await runCommand(production, pathname.slice('/api/'.length), request, response, resolve(folder));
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
}

/**
 * @param {ReturnType<typeof createProductionCommands>} production
 * @param {string} name
 * @param {import('node:http').IncomingMessage} request
 * @param {import('node:http').ServerResponse} response
 * @param {string} folder
 */
async function runCommand(production, name, request, response, folder) {
  if (request.method !== 'POST') {
    send(response, 405, { error: 'commands are POST requests' });
    return;
  }
  if (!READ_COMMANDS.has(name)) {
    send(response, 403, { error: `${name} is not available in the viewer` });
    return;
  }
  try {
    let body = '';
    for await (let chunk of request) body += chunk;
    let args = body ? JSON.parse(body) : {};
    send(response, 200, { result: production.run(name, {
      ...args,
      folder,
    }) ?? null });
  } catch (error) {
    send(response, 400, { error: error.message });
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
 * Serve the editor for one character folder on 127.0.0.1.
 *
 * @param {string} folder
 * @param {Object} [options]
 * @param {number} [options.port] 0 picks a free port
 * @param {string} [options.catalogFolder]
 * @returns {Promise<{ server: import('node:http').Server, url: string }>}
 */
export function startEditorServer(folder, { port = 0, ...options } = {}) {
  let server = createServer(createEditorHandler(folder, options));
  return new Promise((done, fail) => {
    server.once('error', fail);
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
