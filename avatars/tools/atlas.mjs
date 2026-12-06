// Writes a packed avatar with its atlas as lossless WebP (FFMPEG or ffmpeg on the path), and smaller copies listed as
// `atlas.variants`, from which the engine loads the one that fits its size on screen and the device's texture limit.
import { execFileSync } from 'node:child_process';
import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';

import { encodePng } from '../../src/avatar/png.js';
import { blank, blit } from './palette-sheet.mjs';

/**
 * @param {string} folder
 * @param {{ avatar: any, atlas: { width: number, height: number, data: Uint8Array } }} packed
 * @param {{ density: number, widths?: number[] }} options `density`: atlas texels per canvas unit of the full atlas;
 *   `widths` of the smaller copies
 */
export function writeAvatar(folder, { avatar, atlas }, { density, widths = [] }) {
  mkdirSync(folder, { recursive: true });
  let write = (name, image) => {
    let png = join(folder, `${name}.png`);
    writeFileSync(png, encodePng(image));
    execFileSync(process.env.FFMPEG ?? 'ffmpeg', ['-y', '-v', 'error', '-i', png, '-c:v', 'libwebp', '-lossless', '1', join(folder, `${name}.webp`)]);
    unlinkSync(png);
    return { file: `${name}.webp`, width: image.width, height: image.height, density: (density * image.width) / atlas.width };
  };
  let variants = widths.map((width) => {
    let image = blank(width, Math.round((atlas.height * width) / atlas.width));
    blit(atlas, [0, 0, atlas.width, atlas.height], image, [0, 0, image.width, image.height]);
    return write(`atlas-${width}`, image);
  });
  let full = write('atlas', atlas);
  writeFileSync(join(folder, 'avatar.json'), `${JSON.stringify({ ...avatar, atlas: { ...full, variants } })}\n`);
}
