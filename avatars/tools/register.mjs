// Finds where a generated layer sits on its parent image (see src/production/register.js).
//   node avatars/tools/register.mjs <layer.png> <parent.png> [parentPixelsPerLayerPixel=1] [x=0] [y=0]
// The optional numbers are the first guess; the search refines them. Prints the placement in parent pixels and the
// match at the guess without refinement.
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

import { decodePng } from '../../src/avatar/png.js';
import { registerLayer } from '../../src/production/register.js';

export { registerLayer };

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  let [layer, parent, scale = 1, x = 0, y = 0] = process.argv.slice(2);
  let read = (file) => decodePng(readFileSync(file));
  let found = registerLayer(read(layer), read(parent), [Number(scale), Number(x), Number(y)]);
  process.stdout.write(`${JSON.stringify(found, (_, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v))}\n`);
}
