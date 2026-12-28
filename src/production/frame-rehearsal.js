import { compositionFor, placed } from '../scene/format.js';
import { layerPlace, stageFit, turnPoint } from '../scene/geometry.js';
import { stateAt } from '../scene/timeline.js';

export const FRAME_VIEWS = [
  [1440, 900],
  [829, 719],
  [390, 844],
];

function moments(scene, name) {
  let keys = [
    0,
    scene.durationMs,
    ...scene.compositions[name].camera.keys.map(({ atMs }) => atMs),
    ...scene.layers.flatMap((layer) => (placed(scene, name, layer).keys ?? []).map(({ atMs }) => atMs)),
  ];
  let ordered = [...new Set(keys)].sort((a, b) => a - b);
  return ordered.flatMap((at, index) => index ? [
    (ordered[index - 1] + at) / 2,
    at,
  ] : [at]);
}

// The editor supplies the chosen plates' decoded alpha. The folder check only needs geometry.
function edgePoints(width, height) {
  let points = [];
  for (let x = 0; x < width; x += 8) {
    points.push([x + 0.5, 0.5], [x + 0.5, height - 0.5]);
  }
  for (let y = 0; y < height; y += 8) {
    points.push([0.5, y + 0.5], [width - 0.5, y + 0.5]);
  }
  points.push([width - 0.5, height - 0.5]);
  return points;
}

function uncovered(points, plates) {
  for (let [x, y] of points) {
    let clear = 1;
    for (let plate of plates) {
      let { mask, c, s } = plate;
      let dx = x - plate.x;
      let dy = y - plate.y;
      let u = (c * dx + s * dy) / plate.width + 0.5;
      let v = (c * dy - s * dx) / plate.height + 0.5;
      if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
      let index = Math.floor(v * mask.height) * mask.width + Math.floor(u * mask.width);
      clear *= 1 - plate.opacity * mask.alpha[index] / 255;
      if (clear < 1 - 20 / 255) break;
    }
    if (clear >= 1 - 20 / 255) return [[x, y]];
  }
  return [];
}

/**
 * Test corners against plate geometry, or the perimeter against supplied plate alpha.
 * @param {import('../scene/format.js').SceneDocument} scene
 * @param {number[][]} views
 * @param {Map<string, { width: number, height: number, alpha: Uint8Array }>} [masks]
 */
export function rehearseFrame(scene, views = FRAME_VIEWS, masks) {
  return views.map(([width, height]) => {
    let name = compositionFor(scene, width, height);
    let fit = stageFit(scene.compositions[name].stage, width, height);
    let samples = moments(scene, name);
    let corners = [
      [0, 0],
      [width, 0],
      [width, height],
      [0, height],
    ];
    let edges = masks ? edgePoints(width, height) : [];
    let gaps = [];
    for (let time of samples) {
      let state = stateAt(scene, name, time);
      let frame = {
        scene,
        name,
        state,
        fit,
        width,
        height,
      };
      let plates = [];
      for (let layer of scene.layers) {
        let plate = layerPlace(frame, layer.id);
        if (!plate.visible) continue;
        if (masks) {
          let mask = masks.get(layer.asset);
          if (!mask) throw new Error('Missing alpha for ' + layer.asset);
          plates.push({
            ...plate,
            mask,
            c: Math.cos(plate.rotation),
            s: Math.sin(plate.rotation),
          });
        } else plates.push(plate);
      }
      let missed = masks ? uncovered(edges, plates) : corners.filter(([x, y]) => !plates.some((plate) => {
        let local = turnPoint({ x, y }, [plate.x, plate.y], -plate.rotation);
        return Math.abs(local.x - plate.x) <= plate.width / 2 + 0.5
          && Math.abs(local.y - plate.y) <= plate.height / 2 + 0.5;
      }));
      if (missed.length) gaps.push({
        time,
        missed,
      });
    }
    return {
      width,
      height,
      name,
      samples: samples.length,
      gaps,
    };
  });
}
