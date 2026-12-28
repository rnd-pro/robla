import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Local plate origins and source pixels per canvas unit, as used by packAvatar. */
export function sourcePlacements(folder, masterSha256, graph) {
  let file = join(folder, 'out', 'source-placements.json');
  let data = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  let current = data?.masterSha256 === masterSha256 ? data : null;
  let guides = new Set();
  for (let node of Object.values(graph ?? {})) {
    for (let edge of node.inputs) {
      if (edge.role === 'guide' && !graph[edge.slot]) guides.add(edge.slot);
    }
  }
  return {
    scene: current?.masterKind === 'scene',
    isGuide: (slot) => guides.has(slot) || graph?.[slot]?.kind === 'guide',
    get(slot, sha256) {
      let entry = current?.parts?.[slot];
      if (!graph?.[slot] || entry?.sha256 !== sha256) return null;
      let { origin, scale, scaleY = scale } = entry;
      if (!Array.isArray(origin) || origin.length !== 2 || !origin.every(Number.isFinite)
        || !Number.isFinite(scale) || scale <= 0 || !Number.isFinite(scaleY) || scaleY <= 0) {
        throw new Error('Invalid source placement for ' + slot);
      }
      return {
        x: origin[0],
        y: origin[1],
        scale: 1 / scale,
        scaleY: 1 / scaleY,
      };
    },
  };
}
