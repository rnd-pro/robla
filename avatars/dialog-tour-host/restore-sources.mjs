// Restores the source images of build.mjs from Cloudflare Images by the sources folder's private sources.json: downloads
// each original (exact lossless WebP), checks its hash and its pixels' hash, and writes the PNG. A file that is already
// there with the same pixels is left alone; one with other pixels stops the run, so local work is never overwritten.
// The sources folder is HOST_SOURCES (by default tmp/avatar-bust); CIT_API_KEY_PATH names the file with the API token.
// Needs ffmpeg (FFMPEG, by default ffmpeg-7.1).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng, encodePng } from '../../src/avatar/png.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const BUST = process.env.HOST_SOURCES ?? join(HERE, '../../tmp/avatar-bust');
const { account, files } = JSON.parse(readFileSync(join(BUST, 'sources.json'), 'utf8'));
const keyPath = process.env.CIT_API_KEY_PATH;
if (!keyPath) throw new Error('set CIT_API_KEY_PATH to the file with the Cloudflare Images API token');
const headers = { Authorization: `Bearer ${readFileSync(keyPath, 'utf8').trim()}` };
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

let restored = 0;
for (const { path, id, width, height, webp, rgba } of files) {
  const target = join(BUST, path);
  if (existsSync(target)) {
    if (sha(decodePng(readFileSync(target)).data) !== rgba) throw new Error(`${path}: the local file differs from the manifest`);
    continue;
  }
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/images/v1/${id}/blob`, { headers });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (sha(bytes) !== webp) throw new Error(`${path}: the downloaded file differs from the manifest`);
  const data = execFileSync(process.env.FFMPEG ?? 'ffmpeg-7.1',
    ['-v', 'error', '-i', 'pipe:0', '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1'], { input: bytes, maxBuffer: 1 << 28 });
  if (sha(data) !== rgba) throw new Error(`${path}: the decoded pixels differ from the manifest`);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, encodePng({ width, height, data }));
  restored += 1;
}
console.log(`restored ${restored} of ${files.length}, the rest were already there`);
