import { readFileSync, writeFileSync } from 'node:fs';
import { decodePng, encodePng } from '../../src/avatar/png.js';
import { sha256Hex } from '../../src/hash.js';
import { alphaNoise, NOISE_SPECK, cleaned } from '../../src/production/alpha.js';

/**
 * @param {string} original
 * @param {string} output
 * @returns {{original:string, packed:string, specks:number, faint:number, max:number}}
 */
export function packPortraitAlpha(original, output) {
  let bytes = readFileSync(original);
  let source = decodePng(bytes);
  let mask = new Uint8Array(source.width * source.height);
  let stats = alphaNoise(source, mask);
  let image = cleaned(source);
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] === NOISE_SPECK) image.data[4 * i + 3] = 0;
  }
  let packed = encodePng(image);
  if (alphaNoise(decodePng(packed)).specks) throw Error('Review remaining alpha noise');
  writeFileSync(output, packed, {
    flag: 'wx',
  });
  return {
    original: sha256Hex(bytes),
    packed: sha256Hex(packed),
    ...stats,
  };
}
