// Keyforms from landmark handles: a warp's grid moves by a moving-least-squares rigid deformation (Schaefer, McPhail
// and Warren, "Image deformation using moving least squares", 2006) of landmarks measured on the master. Each landmark
// either moves (a handle: a mouth corner, a point on a brow) or stays (a pin: a lid line, the nose base, the edge of
// the region), and every other point follows the rotation and shift that best keeps the landmarks near it, weighted
// by closeness. So a warp says what the face's landmarks do and the skin between them follows, instead of shaping the
// motion with hand-set falloffs; a pinned landmark stays put whatever moves around it.

/**
 * The displacement field of a rigid MLS deformation: at each point the rotation and shift that best map the landmarks
 * onto their moved places, weighted by 1 / distance^(2 alpha). It passes exactly through every landmark.
 * @param {Array<{ at: number[], move: number[] }>} landmarks each landmark's place and its move [dx, dy]
 * @param {{ alpha?: number }} [options] how fast a landmark's pull falls off with distance
 * @returns {(x: number, y: number) => number[]} the move [dx, dy] of a point
 */
export function mlsRigid(landmarks, { alpha = 1 } = {}) {
  let from = landmarks.map(({ at }) => at);
  let to = landmarks.map(({ at: [x, y], move: [dx, dy] }) => [x + dx, y + dy]);
  return (x, y) => {
    let weights = [];
    for (let i = 0; i < from.length; i += 1) {
      let d2 = (from[i][0] - x) ** 2 + (from[i][1] - y) ** 2;
      if (d2 < 1e-12) return [to[i][0] - x, to[i][1] - y];
      weights.push(1 / d2 ** alpha);
    }
    let total = weights.reduce((sum, w) => sum + w, 0);
    let mean = (points) => [0, 1].map((k) => points.reduce((sum, p, i) => sum + weights[i] * p[k], 0) / total);
    let [px, py] = mean(from);
    let [qx, qy] = mean(to);
    // The best rotation is the angle of the weighted sum of q^ times the conjugate of p^ (complex numbers).
    let re = 0;
    let im = 0;
    for (let i = 0; i < from.length; i += 1) {
      let [ax, ay] = [from[i][0] - px, from[i][1] - py];
      let [bx, by] = [to[i][0] - qx, to[i][1] - qy];
      re += weights[i] * (bx * ax + by * ay);
      im += weights[i] * (by * ax - bx * ay);
    }
    let length = Math.hypot(re, im);
    let [cos, sin] = length ? [re / length, im / length] : [1, 0];
    let [vx, vy] = [x - px, y - py];
    return [qx + cos * vx - sin * vy - x, qy + sin * vx + cos * vy - y];
  };
}

/**
 * A warp offset (`faceWarp`'s `offset(x, y, values)`) from landmarks: at each combination of input values
 * `handles(values)` gives the moving landmarks ({ at, move }), `pins` the places that stay, and every grid point moves
 * by the rigid MLS field of both. `weight(x, y)`, when given, scales the field (keep the warp's border still).
 * @param {{ pins: number[][], handles: (values: Record<string, number>) => Array<{ at: number[], move: number[] }>,
 *   weight?: (x: number, y: number) => number, alpha?: number }} options
 */
export function landmarkOffset({ pins, handles, weight = () => 1, alpha = 1 }) {
  let fields = new WeakMap();
  return (x, y, values) => {
    if (!fields.has(values)) {
      let moving = handles(values);
      let still = moving.every(({ move: [dx, dy] }) => !dx && !dy);
      fields.set(values, still ? null : mlsRigid([...pins.map((at) => ({ at, move: [0, 0] })), ...moving], { alpha }));
    }
    let field = fields.get(values);
    if (!field) return [0, 0];
    let w = weight(x, y);
    return w ? field(x, y).map((value) => w * value) : [0, 0];
  };
}
