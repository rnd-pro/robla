// Stages what the app bundle carries so it runs without a robla checkout or a Node.js install:
//   src-tauri/runtime/robla - the published robla files (package.json `files`) with the installed packages the editor
//                             loads (symbiote-ui and Symbiote.js; robla has no runtime dependency of its own)
//   src-tauri/runtime/node  - the Node.js binary that runs it: NODE_BINARY, or the one running this script
// `cargo tauri build` runs it first (beforeBuildCommand). The folder is not in Git.
//   node desktop/scripts/stage-runtime.mjs
import { execFileSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const RUNTIME = fileURLToPath(new URL('../src-tauri/runtime/', import.meta.url));
/** Test-only packages: the editor never loads them. */
const DEV_ONLY = ['linkedom', 'htmlparser2', 'css-select', 'css-what', 'cssomnom', 'dom-serializer', 'domelementtype', 'domhandler', 'domutils', 'entities', 'html-escaper', 'nth-check', 'boolbase', 'uhyphen'];

rmSync(RUNTIME, { recursive: true, force: true });
let packed = mkdtempSync(join(tmpdir(), 'robla-stage-'));
try {
  // npm 11 reports the packed file by package name, earlier versions in a list.
  let report = JSON.parse(execFileSync('npm', ['pack', '--json', '--pack-destination', packed], { cwd: ROOT, encoding: 'utf8' }));
  let { filename } = Object.values(report)[0];
  mkdirSync(join(RUNTIME, 'robla'), { recursive: true });
  execFileSync('tar', ['-xzf', join(packed, filename), '-C', join(RUNTIME, 'robla'), '--strip-components', '1']);
} finally {
  rmSync(packed, { recursive: true, force: true });
}
for (let name of readdirSync(join(ROOT, 'node_modules')).filter((name) => !name.startsWith('.') && !DEV_ONLY.includes(name))) {
  cpSync(join(ROOT, 'node_modules', name), join(RUNTIME, 'robla/node_modules', name), { recursive: true, dereference: true });
}
let node = process.env.NODE_BINARY ?? process.execPath;
mkdirSync(join(RUNTIME, 'node/bin'), { recursive: true });
cpSync(node, join(RUNTIME, 'node/bin/node'), { dereference: true });
chmodSync(join(RUNTIME, 'node/bin/node'), 0o755);
let version = execFileSync(join(RUNTIME, 'node/bin/node'), ['--version'], { encoding: 'utf8' }).trim();
process.stdout.write(`staged robla and Node.js ${version} in ${RUNTIME}\n`);
