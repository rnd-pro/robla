// Builds the dialog tour's host avatar from its generated layer images: cuts them into rig layers, writes the skin
// folder (body layers at the master's 2 px per unit, head layers at the head master's resolution with a placement),
// builds the rig from the layers' bounds and packs it with the atlases of every size.
//
// The images are not in Git. They live in a sources folder (HOST_SOURCES, by default tmp/avatar-bust), filled by
// restore-sources.mjs; the build writes rig/skin and rig/out inside that folder. The shipped files are
// rig/out/avatar.json and rig/out/atlas*.webp, copied to examples/dialog-tour/assets/host/. Needs ffmpeg with libwebp
// (FFMPEG, by default ffmpeg-7.1).
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng, encodePng } from '../../src/avatar/png.js';
import { packAvatar, readSkin } from '../../src/avatar/pack.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const BUST = process.env.HOST_SOURCES ?? join(HERE, '../../tmp/avatar-bust');
const SKIN = join(BUST, 'rig/skin');
const OUT = join(BUST, 'rig/out');
mkdirSync(SKIN, { recursive: true });
mkdirSync(OUT, { recursive: true });

const W = 512, H = 768, BODY = 2;
// head master = master square 304 px at (365, 165) enlarged to 1024
const HEAD = { origin: [365 / BODY, 165 / BODY], scale: 1024 / (304 / BODY) };
const load = (f) => decodePng(readFileSync(join(BUST, f)));
const blank = (img) => ({ width: img.width, height: img.height, data: new Uint8Array(img.data.length) });
const pick = (img, keep) => { const out = blank(img); for (let i = 0; i < img.width * img.height; i++) if (img.data[4*i+3] && keep(i % img.width, (i / img.width) | 0)) out.data.set(img.data.subarray(4*i, 4*i+4), 4*i); return out; };
const bounds = (img) => { let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1; for (let i = 0; i < img.width * img.height; i++) if (img.data[4*i+3] > 8) { const x = i % img.width, y = (i / img.width) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return [x0, y0, x1 + 1, y1 + 1]; };
// the first empty row below `from` inside the image (the gap between a brow and its eye)
const gapRow = (img, from, to) => { for (let y = from; y < to; y++) { let any = false; for (let x = 0; x < img.width && !any; x++) any = img.data[4*(y*img.width+x)+3] > 8; if (!any) return y; } return from; };

const layers = {}; // id -> { img, place }
// Three groups; every layer is whole and comes from the smallest group that holds it:
// body = the master (2 px per unit); head = the master's region 444x666 at (290, 0) redrawn at 1024x1536;
// face = the master's square 304 at (365, 165) redrawn at 1024x1024
const HEADG = { origin: [290 / BODY, 0], scale: 1024 / (444 / BODY) };
const put = (place) => (id, img) => { layers[id] = { img, place }; };
const body = put(null), headg = put(HEADG), faceg = put(HEAD);
const mid = 512; // the face's centre line in face space
// hair in strand parts, each whole (hidden roots drawn) and under its own physics: the back mass and its two outer
// clumps, the two long locks (one image, split at the centre line), the central bangs and the two face-framing strands
// parts that came back off their source by a few pixels move by the shift of their best colour match
const shifted = (img, dx, dy) => { const out = blank(img); for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) { const sx = x - dx, sy = y - dy;
  if (sx >= 0 && sy >= 0 && sx < img.width && sy < img.height) out.data.set(img.data.subarray(4 * (sy * img.width + sx), 4 * (sy * img.width + sx) + 4), 4 * (y * img.width + x)); } return out; };
const SHIFT = { back_l: [-4, -2], fringe_l: [2, -2], fringe_r: [4, 0] };
const part = (name) => shifted(load(`hs_${name}/result.png`), ...(SHIFT[name] ?? [0, 0]));
for (const p of ['c', 'l', 'r']) body(`hair.back.${p}`, part(`back_${p}`));
// the garment's back wall seen through the neck opening, behind the neck: generated wider than the opening, scaled
// about its top centre to fit between the collar tips
{ const src = load('collar_back/result.png'), out = blank(src), K = 0.8, CX = 511.5, TOP = 496;
  const [x0, y0, x1] = bounds(src), cx = (x0 + x1) / 2;
  for (let y = 0; y < src.height; y++) for (let x = 0; x < src.width; x++) { const sx = Math.round(cx + (x - CX) / K), sy = Math.round(y0 + (y - TOP) / K);
    if (sx >= 0 && sy >= 0 && sx < src.width && sy < src.height && src.data[4 * (sy * src.width + sx) + 3] > 6) out.data.set(src.data.subarray(4 * (sy * src.width + sx), 4 * (sy * src.width + sx) + 4), 4 * (y * src.width + x)); }
  body('collar.back', out); }
// the torso is redrawn without armholes, so the blouse can lie over the arms (see withBlouseFront)
body('clothing', load('torso/merged.png'));
{ const locks = load('locks_root/merged.png'); body('hair.lock.r', pick(locks, (x) => x < W)); body('hair.lock.l', pick(locks, (x) => x >= W)); }
body('arm.r', load('skin/arm_r.png'));
body('arm.l', load('skin/arm_l.png'));
headg('ears', load('hg_ears/result.png'));
headg('face', load('hg_face_clean/clean.png')); // the face base without its blush
{ // the blush: the difference inside the face, 10 px away from its outline (the outline only differs by noise)
  const b = load('hg_face_clean/blush.png'), f = layers.face.img, Wb = b.width, inside = new Uint8Array(Wb * b.height);
  for (let i = 0; i < inside.length; i++) inside[i] = f.data[4 * i + 3] >= 235 ? 1 : 0; // generated interiors sit at 240-254
  let core = inside; for (let k = 0; k < 10; k++) { const n = new Uint8Array(core.length); for (let i = Wb; i < core.length - Wb; i++) n[i] = core[i] && core[i - 1] && core[i + 1] && core[i - Wb] && core[i + Wb] ? 1 : 0; core = n; }
  headg('blush', pick(b, (x, y) => core[y * Wb + x] && y > 500)); }
// the neck stays on the body and the head turns on it: split the face base along its jaw line (the first dark outline
// pixel below the cheeks in each column); only columns with neck below the line keep it, and 60 px above it filled with neck skin hide under the chin, so a
// roll or a turn of the head never opens a gap; the neck keeps its whole flared base; the face fades out over 3 px below
{ const f = layers.face.img, Wf = f.width, neck = blank(f); const dark = (i) => f.data[i + 3] > 128 && f.data[i] + f.data[i + 1] + f.data[i + 2] < 330;
  let chin = 0;
  for (let x = 0; x < Wf; x++) { let jaw = -1; for (let y = 820; y < f.height && jaw < 0; y++) if (dark(4 * (y * Wf + x))) jaw = y;
    if (jaw < 0) continue; chin = Math.max(chin, jaw);
    const below = 4 * ((jaw + 10) * Wf + x);
    if (f.data[below + 3] > 200 && !dark(below)) { // only columns with neck under the jaw, the hidden part filled with neck skin
      for (let y = Math.max(0, jaw - 60); y < jaw + 10; y++) neck.data.set(f.data.subarray(below, below + 4), 4 * (y * Wf + x));
      for (let y = jaw + 10; y < f.height; y++) { const i = 4 * (y * Wf + x); if (f.data[i + 3]) neck.data.set(f.data.subarray(i, i + 4), i); } }
    else { // beside the upper neck: its flared base and the shoulder skin start below a gap under the face's outline
      let y = jaw; while (y < f.height && f.data[4 * (y * Wf + x) + 3] > 40) y++;
      for (; y < f.height; y++) { const i = 4 * (y * Wf + x); if (f.data[i + 3]) neck.data.set(f.data.subarray(i, i + 4), i); } }
    for (let y = jaw + 2; y < f.height; y++) { const i = 4 * (y * Wf + x) + 3; f.data[i] = y < jaw + 5 ? Math.round(f.data[i] * (jaw + 5 - y) / 3) : 0; } }
  headg('neck', neck); layers.neck.chin = chin; }
headg('nose', load('hg_nose/result.png'));
headg('hair.crown', load('hg_crown/result.png'));
for (const p of ['c', 'l', 'r']) headg(`hair.fringe.${p}`, part(`fringe_${p}`));
const white = load('eyes/white.png'), iris = load('irises/resized.png'), lash = load('eyes/lash.png');
for (const [side, keep] of [['r', (x) => x < mid], ['l', (x) => x >= mid]]) {
  faceg(`eye.white.${side}`, pick(white, keep));
  // the catch lights are their own layer (they shift half as far as the iris when the eyes move); under them the iris
  // is filled with the mean of its other pixels nearby
  const ir = pick(iris, keep), hl = blank(ir), Wi = ir.width;
  const light = (i) => ir.data[i + 3] > 128 && Math.min(ir.data[i], ir.data[i + 1], ir.data[i + 2]) > 200;
  const isHl = new Uint8Array(Wi * ir.height); for (let i = 0; i < isHl.length; i++) if (light(4 * i)) { isHl[i] = 1; hl.data.set(ir.data.subarray(4 * i, 4 * i + 4), 4 * i); }
  for (let i = 0; i < isHl.length; i++) { if (!isHl[i]) continue; const x = i % Wi, y = (i / Wi) | 0; const sum = [0, 0, 0]; let n = 0;
    for (let dy = -8; dy <= 8; dy++) for (let dx = -8; dx <= 8; dx++) { const j = (y + dy) * Wi + x + dx; if (j < 0 || j >= isHl.length || isHl[j] || ir.data[4 * j + 3] < 128) continue; for (let k = 0; k < 3; k++) sum[k] += ir.data[4 * j + k]; n++; }
    if (n) for (let k = 0; k < 3; k++) ir.data[4 * i + k] = Math.round(sum[k] / n); }
  faceg(`eye.iris.${side}`, ir);
  faceg(`eye.light.${side}`, hl);
  const both = pick(lash, keep);
  const [, top, , bottom] = bounds(both);
  const gap = gapRow(both, top + 10, bottom);
  faceg(`brow.${side}`, pick(both, (x, y) => y < gap));
  faceg(`eye.lash.${side}`, pick(both, (x, y) => y >= gap));
}
// the mouth's drawn positions, each one edit of the face group: the closed smile, slightly open and wide open ('a') on
// one layer, wide with teeth ('i', 'e') and round ('o', 'u') on their own; the last two are fitted to the smile's size
// and lip line (face pixels: scale across and down about a point, then shift down)
const fit = (img, [kx, ky], cx, cy, dy) => { const out = blank(img); for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
  const sx = cx + (x - cx) / kx, sy = cy + (y - dy - cy) / ky, x0 = Math.floor(sx), y0 = Math.floor(sy); if (x0 < 0 || y0 < 0 || x0 >= img.width - 1 || y0 >= img.height - 1) continue;
  const fx = sx - x0, fy = sy - y0, sum = [0, 0, 0, 0];
  for (const [ox, oy, w] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) { const i = 4 * ((y0 + oy) * img.width + x0 + ox), a = img.data[i + 3] * w; for (let c = 0; c < 3; c++) sum[c] += img.data[i + c] * a; sum[3] += a; }
  if (sum[3] >= 1) out.data.set([sum[0] / sum[3], sum[1] / sum[3], sum[2] / sum[3], sum[3]].map(Math.round), 4 * (y * img.width + x)); } return out; };
faceg('mouth', load('mouth/resized.png'));
layers.mouth.frames = { half: load('mouth_half/resized.png'), open: load('mouth_open/resized.png') };
faceg('mouth.wide', fit(load('mouth_wide/resized.png'), [0.88, 0.88], 510, 775, 0));
faceg('mouth.round', fit(load('mouth_round/resized.png'), [1.45, 1.05], 510, 773, 18));
// Moving highlights: a generated highlight map of a hair part (white = shine) splits it into the hair without its
// shine (the highlight filled with the mean of the unlit hair around it) and a shine layer on top, clipped to the
// part, that slides against the head turn like light on gloss. At rest the two add up to the original.
const SHINE = { 'hair.back.c': 'light_back_c', 'hair.back.l': 'light_back_l', 'hair.back.r': 'light_back_r', 'hair.lock.r': 'light_locks',
  'hair.lock.l': 'light_locks', 'hair.crown': 'light_crown', 'hair.fringe.c': 'light_fringe_c', 'hair.fringe.l': 'light_fringe_l', 'hair.fringe.r': 'light_fringe_r' };
const boxBlur = (f, w, h, r) => { const t = new Float32Array(f.length);
  for (let y = 0; y < h; y++) { let s = 0; for (let x = -r; x <= r; x++) s += f[y * w + Math.min(w - 1, Math.max(0, x))]; for (let x = 0; x < w; x++) { t[y * w + x] = s; s += f[y * w + Math.min(w - 1, x + r + 1)] - f[y * w + Math.max(0, x - r)]; } }
  for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += t[Math.min(h - 1, Math.max(0, y)) * w + x]; for (let y = 0; y < h; y++) { f[y * w + x] = s; s += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x]; } }
  return f; };
const shines = [];
for (const [id, mapName] of Object.entries(SHINE)) {
  const { img, place } = layers[id];
  const map = load(`maps/${mapName}/result.png`);
  const W2 = img.width, H2 = img.height, n = W2 * H2;
  const glow = new Float32Array(n);
  for (let i = 0; i < n; i++) { const g = (map.data[4 * i] + map.data[4 * i + 1] + map.data[4 * i + 2]) / 765; const t = Math.min(1, Math.max(0, (g - 0.2) / 0.5)); glow[i] = img.data[4 * i + 3] ? t * t * (3 - 2 * t) : 0; }
  // the unlit hair colour around each highlight: a blur of the hair weighted away from the shine
  const sums = [0, 1, 2].map(() => new Float32Array(n)), weight = new Float32Array(n);
  for (let i = 0; i < n; i++) { const k = (1 - glow[i]) * img.data[4 * i + 3] / 255; weight[i] = k; for (let c = 0; c < 3; c++) sums[c][i] = img.data[4 * i + c] * k; }
  for (const f of [...sums, weight]) for (let pass = 0; pass < 2; pass++) boxBlur(f, W2, H2, 10);
  const base = blank(img), shine = blank(img);
  for (let i = 0; i < n; i++) {
    const a = img.data[4 * i + 3]; if (!a) continue;
    const m = glow[i];
    for (let c = 0; c < 3; c++) { const fill = weight[i] > 1e-3 ? sums[c][i] / weight[i] : img.data[4 * i + c]; base.data[4 * i + c] = Math.round(img.data[4 * i + c] * (1 - m) + fill * m); shine.data[4 * i + c] = img.data[4 * i + c]; }
    base.data[4 * i + 3] = a; shine.data[4 * i + 3] = Math.round(a * m);
  }
  layers[id] = { img: base, place };
  layers[`${id}.shine`] = { img: shine, place };
  shines.push(id);
}

// near-zero alpha left by the generator would make a layer's mesh cover its whole image
for (const l of Object.values(layers)) for (const img of [l.img, ...Object.values(l.frames ?? {})]) for (let i = 3; i < img.data.length; i += 4) if (img.data[i] < 6) img.data[i] = 0;

// skin folder and placements
const placement = {};
for (const [id, l] of Object.entries(layers)) {
  writeFileSync(join(SKIN, `${id}.png`), encodePng(l.img));
  for (const [name, img] of Object.entries(l.frames ?? {})) writeFileSync(join(SKIN, `${id}@${name}.png`), encodePng(img));
  if (l.place) placement[id] = l.place;
}
writeFileSync(join(SKIN, 'placement.json'), JSON.stringify(placement, null, 2));

// bounds in canvas units
const rectOf = (id) => { const { img, place } = layers[id]; const [x0, y0, x1, y1] = bounds(img); const p = place ?? { origin: [0, 0], scale: BODY }; return [p.origin[0] + x0 / p.scale, p.origin[1] + y0 / p.scale, (x1 - x0) / p.scale, (y1 - y0) / p.scale]; };
const grow = ([x, y, w, h], m) => [x - m, y - m, w + 2 * m, h + 2 * m];
const R = Object.fromEntries(Object.keys(layers).map((id) => [id, rectOf(id)]));
console.log(Object.entries(R).map(([id, r]) => `${id} ${r.map((v) => v.toFixed(0)).join(',')}`).join('\n'));

// strand parts: the turn warp they hang from, the bend amount at the tip (canvas units) and their physics chain;
// neighbours get different lengths and stiffness so they do not swing as one piece
const STRANDS = [
  { id: 'hair.back.c', turn: 'turn.back', amount: 10, chain: [4, 70, 16, 0.06, 20] },
  { id: 'hair.back.l', turn: 'turn.back', amount: 14, chain: [4, 55, 20, 0.07, 28] },
  { id: 'hair.back.r', turn: 'turn.back', amount: 14, chain: [4, 60, 22, 0.07, 28] },
  { id: 'hair.lock.l', turn: 'turn.locks', amount: 10, chain: [4, 48, 24, 0.07, 40] },
  { id: 'hair.lock.r', turn: 'turn.locks', amount: 10, chain: [4, 52, 27, 0.07, 40] },
  { id: 'hair.fringe.c', turn: 'turn.fringe', amount: 4, chain: [3, 22, 60, 0.1, 30] },
  { id: 'hair.fringe.l', turn: 'turn.fringe', amount: 7, chain: [3, 34, 40, 0.09, 35] },
  { id: 'hair.fringe.r', turn: 'turn.fringe', amount: 7, chain: [3, 36, 44, 0.09, 35] },
];
const P = (id, min, max, keys) => ({ id, min, max, default: 0, ...(keys ? { keys } : {}) });
const sym = (id) => P(id, -1, 1, [-1, 0, 1]);
// the mouth's keys: below 0.15 of mouth.open it is closed, from 0.15 slightly open, from 0.455 wide open; a form above
// 0.45 (the engine's 'i', 'e' and happy) shows the wide mouth, below -0.25 ('o', 'u') the round one
const MOUTH_OPEN = [0, 0.14, 0.16, 0.45, 0.46, 1];
const MOUTH_FORM = [-1, -0.3, -0.2, 0.4, 0.5, 1];
const parameters = [P('blush', 0, 1), P('breath', 0, 1), P('eyes.open', 0, 1), P('mouth.open', 0, 1, MOUTH_OPEN), { id: 'mouth.form', min: -1, max: 1, default: 0.2, keys: MOUTH_FORM }, P('arm.l', 0, 1, [0, 0.5, 1]), P('arm.r', 0, 1, [0, 0.5, 1]),
  sym('arm.l.wave'), sym('arm.r.wave'), sym('brows.y'), sym('brows.angle'), sym('head.yaw'), sym('body.yaw'), sym('head.pitch'), sym('head.roll'), sym('gaze.x'), sym('gaze.y'),
  ...STRANDS.flatMap(({ id }) => [sym(`${id}.sway`), sym(`${id}.tip`)]),
  ...['r', 'l'].flatMap((s) => [0, 1, 2].map((k) => sym(`arm.${s}.swing${k}`)))];
parameters.find((p) => p.id === 'eyes.open').default = 1;
parameters.push({ ...P('parallax.amount', 0, 1), default: 1 }); // full strength
const keys3 = [-1, 0, 1];
const ARM_KEYS = [0, 0.5, 1];
// inner parallax: strands and folds (the packer's contrast weights) follow an offset made of the general motion, so
// they shift further than flat areas: each strand by the head turn and tilt and by its own physics sway, the clothing
// by the head turn and the breath; `parallax.amount` scales it
const amounts = [0, 1];
const strandOffset = (sway) => amounts.flatMap((a) => keys3.flatMap((yaw) => keys3.flatMap((pitch) => keys3.map((s) => [a * (3 * yaw + sway * s), a * -2 * pitch]))));
const parallax = [
  ...STRANDS.map(({ id }) => ({ id, axes: ['parallax.amount', 'head.yaw', 'head.pitch', `${id}.sway`],
    keyforms: strandOffset(id.startsWith('hair.back') ? 4 : id.startsWith('hair.lock') ? 3 : 2.5) })),
  // the arms by their own raise and wrist wave; outward is image-left for the right arm, so its sign flips
  ...['r', 'l'].map((side) => ({ id: `arm.${side}`, axes: ['parallax.amount', `arm.${side}`, `arm.${side}.wave`],
    keyforms: amounts.flatMap((a) => ARM_KEYS.flatMap((raise) => keys3.map((wave) => [a * ((side === 'r' ? 1 : -1) * 4 * raise + 3 * wave), a * 2 * raise]))) })),
  { id: 'clothing', axes: ['parallax.amount', 'head.yaw', 'body.yaw', 'breath'], keyforms: amounts.flatMap((a) => keys3.flatMap((yaw) => keys3.flatMap((body) => [0, 1].map((b) => [a * (5 * yaw + 4 * body), a * -3 * b])))) },
];
const parallaxOf = (id) => (STRANDS.some((strand) => strand.id === id) ? { id, root: id.startsWith('hair.fringe') ? [0.15, 0.8, 0] : [0.08, 0.55, 0] }
  : id === 'clothing' ? { id: 'clothing', root: [0, 1, 0.35] } : id.startsWith('arm.') ? { id, root: [0.1, 0.6, 0] } : null);

// a warp grid's keyform: offset(c, r) -> [dx, dy] for every point, row by row
const grid = (cols, rows, f) => { const k = []; for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) k.push(...f(c / cols, r / rows)); return k; };
// a hanging strand: the top stays, sway bends it evenly, tip bends its lower end
const bend = (id, parent, rect, amount, sway, tip) => ({ id, type: 'warp', parent, rect, grid: { cols: 2, rows: 6 }, axes: [sway, tip],
  keyforms: keys3.flatMap((s) => keys3.map((t) => grid(2, 6, (u, v) => [amount * (s * v ** 1.4 + 0.6 * t * v ** 3), 0]))) });

const face = R.face; const fc = [face[0] + face[2] / 2, face[1] + face[3] * 0.45];
// Live2D-style head turn (the vector rig's scheme): every depth group hangs from a warp over its own box that slides
// it by depth (near parts further, the back hair and ears against the turn) and curves it (the middle moves more than
// the edges, so the near side widens); amplitudes in canvas units at full turn, the fringe's slide grows to its tips
const box = (...ids) => { const rs = ids.map((id) => R[id]); const x0 = Math.min(...rs.map((r) => r[0])), y0 = Math.min(...rs.map((r) => r[1])); return [x0, y0, Math.max(...rs.map((r) => r[0] + r[2])) - x0, Math.max(...rs.map((r) => r[1] + r[3])) - y0]; };
const TURN_MARGIN = 30;
const turn = (id, ids, [sx, sy], [bx, by], growing = false, hanging = false) => { const rect = grow(box(...ids), TURN_MARGIN); const [cx, cy, hw, hh] = [rect[0] + rect[2] / 2, rect[1] + rect[3] / 2, rect[2] / 2, rect[3] / 2];
  return { id, type: 'warp', parent: 'head', rect, grid: { cols: 4, rows: 4 }, axes: ['head.yaw', 'head.pitch'],
    keyforms: keys3.flatMap((yaw) => keys3.map((pitch) => grid(4, 4, (u, v) => { const reach = growing ? 0.25 + 0.75 * v : hanging ? Math.max(0, 1 - 1.6 * v) : 1; const pu = 2 * u - 1, pv = 2 * v - 1;
      return [yaw * (sx * reach + bx * (1 - pu * pu)), -pitch * (sy * reach + by * (1 - pv * pv))]; }))) }; };
// the body turns and breathes as one: a warp over the whole canvas (so a raised arm never leaves it) carries the head,
// neck, clothing and shoulders; body.yaw slides the torso, more at the shoulders than at the waist, and curves it (the
// middle further than the sides, so the near shoulder widens and the far one narrows); the breath lifts the shoulder
// line and everything above it, fading out to the chest
const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const TORSO = { slide: 5, curve: 6, rise: 1, follow: 0.3 }; // canvas units at a full body turn and a full breath; follow: share of the head turn the body takes
const torsoBox = box('clothing', 'arm.r', 'arm.l');
const torsoOffset = (x, y, yaw, b) => {
  const pu = Math.min(1, ((x - (torsoBox[0] + torsoBox[2] / 2)) / (torsoBox[2] / 2)) ** 2);
  const v = Math.min(1, Math.max(0, (y - torsoBox[1]) / torsoBox[3]));
  return [yaw * (TORSO.slide * (1 - 0.7 * v) + TORSO.curve * (1 - pu) * (1 - 0.5 * v)), -TORSO.rise * b * (1 - smooth(0.15, 0.5, v))];
};
const TORSO_GRID = 8;
const torsoWarp = () => ({ id: 'torso', type: 'warp', parent: 'spine', rect: [0, 0, W, H], grid: { cols: TORSO_GRID, rows: TORSO_GRID }, axes: ['body.yaw', 'head.yaw', 'breath'],
  keyforms: keys3.flatMap((yaw) => keys3.flatMap((head) => [0, 1].map((b) => grid(TORSO_GRID, TORSO_GRID, (u, v) => torsoOffset(u * W, v * H, yaw + TORSO.follow * head, b))))) });
// the skeleton under the torso: the spine leans with part of the head roll and lifts the chest when the head looks up,
// around the waist; each clavicle turns on the base of the neck and lifts its shoulder on the breath and when its arm
// rises (degrees at full parameter)
const SPINE = { lean: 1.5, lift: 1.5 };
const CLAVICLE = { breath: 1.5, shrug: 1.5 };
const spineBone = () => ({ id: 'spine', type: 'bone', parent: 'chest', pivot: [W / 2, H - 8], axes: ['head.roll', 'head.pitch'],
  keyforms: keys3.flatMap((roll) => keys3.map((pitch) => [SPINE.lean * roll, 0, -SPINE.lift * pitch, 1, 1])) });
// an arm's elbow, wrist and knuckles on its centre line, at fixed shares of its length from the shoulder pivot to the
// fingertips (the narrowest points of the silhouette: the elbow near 37 %, the wrist near 73 %)
const ARM_JOINTS = [0.37, 0.73, 0.855];
const ARM_SWING = [2, 4, 8, 7]; // degrees per unit of physics swing: upper arm, forearm, hand, fingers
// the greeting at arm raise 0, 0.5 and 1 (degrees, positive outward): the arm keeps its drawn shape (a fold of this
// front-view art reads wrong at the elbow); the shoulder turns back what the clavicle's lift pushes the hand outward; the wave swings forearm, hand and fingers
// a little to one side of the rest pose and as far back to the other (degrees per unit of wave; the engine waves at 0.15)
const GREET = { shoulder: [0, -1, -2], elbow: [0, 0, 0], hand: [0, 0, 0], waveFore: 25, waveHand: 35, waveFingers: 25 };
const armJoints = (side, pivot) => {
  const { img } = layers[`arm.${side}`]; const r = R[`arm.${side}`];
  const centre = (y) => { const row = Math.round(y * BODY); let sum = 0, n = 0; for (let x = 0; x < img.width; x++) if (img.data[4 * (row * img.width + x) + 3] > 128) { sum += x; n++; } return n ? sum / n / BODY : pivot[0]; };
  const at = (share) => { const y = pivot[1] + share * (r[1] + r[3] - pivot[1]); return [centre(y), y]; };
  return { elbow: at(ARM_JOINTS[0]), wrist: at(ARM_JOINTS[1]), knuckles: at(ARM_JOINTS[2]) };
};
const nodes = [
  { id: 'chest', type: 'bone', pivot: [256, 760], axes: ['breath'], keyforms: [[0, 0, 0, 1, 1], [0, 0, -2, 1, 1.008]] },
  spineBone(),
  torsoWarp(),
  { id: 'head', type: 'bone', parent: 'torso', pivot: [fc[0], HEADG.origin[1] + layers.neck.chin / HEADG.scale - 6], axes: ['head.roll'], keyforms: [[-6, 0, 0, 1, 1], [0, 0, 0, 1, 1], [6, 0, 0, 1, 1]] },
  // the long back hair and the locks hang from the head: their top turns with it, the slide fades out down the box
  turn('turn.back', ['hair.back.c', 'hair.back.l', 'hair.back.r'], [-4, -2], [0, 0], false, true),
  turn('turn.locks', ['hair.lock.l', 'hair.lock.r'], [3, 1.5], [0, 0], false, true),
  turn('turn.ears', ['ears'], [-2, -1], [0, 0]), turn('turn.face', ['face'], [0, 0], [6, 3]),
  turn('turn.eyes', ['eye.lash.r', 'eye.lash.l'], [4, 2.5], [2.5, 1.5]), turn('turn.brows', ['brow.r', 'brow.l'], [5, 3], [2.5, 1.5]),
  turn('turn.nose', ['nose'], [7, 4], [0, 0]), turn('turn.blush', ['blush'], [3, 1.5], [2, 0]), turn('turn.mouth', ['mouth'], [5, 2.5], [1.5, 0]),
  turn('turn.crown', ['hair.crown'], [1.5, 1], [5, 2.5]), turn('turn.fringe', ['hair.fringe.c', 'hair.fringe.l', 'hair.fringe.r'], [6.5, 3], [4, 1.5], true),
  ...STRANDS.map(({ id, turn: parent, amount }) => bend(`bend.${id}`, parent, grow(R[id], 4), amount, `${id}.sway`, `${id}.tip`)),
];
// the jaw drops a little as the mouth opens: the face below the lip line moves down, most at the chin and fading to
// the sides; the mouth follows by a share of it (canvas units at a fully open mouth)
const JAW = { drop: 3, mouth: 0.35, lip: 199, half: 18, side: 55 };
const chinY = HEADG.origin[1] + layers.neck.chin / HEADG.scale;
const jawRect = grow(R.face, 4);
nodes.push({ id: 'jaw', type: 'warp', parent: 'turn.face', rect: jawRect, grid: { cols: 8, rows: 16 }, axes: ['mouth.open'],
  keyforms: MOUTH_OPEN.map((open) => grid(8, 16, (u, v) => { const x = jawRect[0] + u * jawRect[2], y = jawRect[1] + v * jawRect[3];
    return [0, JAW.drop * open * smooth(JAW.lip, chinY - 6, y) * (1 - smooth(JAW.half, JAW.side, Math.abs(x - fc[0])))]; })) });
nodes.push({ id: 'jaw.mouth', type: 'bone', parent: 'turn.mouth', pivot: [0, 0], axes: ['mouth.open'], keyforms: MOUTH_OPEN.map((open) => [0, 0, JAW.drop * JAW.mouth * open, 1, 1]) });
// the drawn positions open further continuously: each stretches down from the upper lip with mouth.open (one factor
// per key; the base layer starts its wide open frame squashed, where the slightly open one left off), and the form
// lifts or drops the corners
const mouthRect = grow(box('mouth', 'mouth.wide', 'mouth.round'), 8), LIP_TOP = 195.5;
const mouthWarp = (id, stretch) => ({ id, type: 'warp', parent: 'jaw.mouth', rect: mouthRect, grid: { cols: 6, rows: 8 }, axes: ['mouth.open', 'mouth.form'],
  keyforms: stretch.flatMap((k) => MOUTH_FORM.map((form) => grid(6, 8, (u, v) => { const x = mouthRect[0] + u * mouthRect[2], y = mouthRect[1] + v * mouthRect[3];
    const side = (x - fc[0]) / 15, corner = Math.min(1, side * side);
    return [Math.sign(side) * 0.6 * form * corner, Math.max(0, y - LIP_TOP) * (k - 1) - 1.2 * form * corner]; }))) });
nodes.push(mouthWarp('mouth.warp', [1, 1, 0.85, 1.2, 0.68, 1]), mouthWarp('mouth.warp.shape', [0.8, 0.8, 0.8, 0.95, 0.96, 1.15]));
// which mouth layer shows: the wide and round ones while the mouth is open and the form asks for them
const mouthShown = (id) => ({ axes: ['mouth.form', 'mouth.open'], keyforms: MOUTH_FORM.flatMap((form) => MOUTH_OPEN.map((open) => {
  const shape = open < 0.15 ? 'mouth' : form >= 0.5 ? 'mouth.wide' : form <= -0.3 ? 'mouth.round' : 'mouth';
  return [shape === id ? 1 : 0]; })) });
// the brows carry the mood: brows.y lifts them, brows.angle -1 lifts the inner ends (worried) and
// 1 lowers them; canvas units, the inner end being the one nearer the face's centre
const BROWS = { lift: 7, inner: 5, middle: 1.75, outer: -1.75 };
for (const s of ['l', 'r']) {
  const rect = grow(R[`brow.${s}`], 3);
  const inner = rect[0] + rect[2] / 2 < fc[0] ? 2 : 0;
  const tilt = (col) => (col === inner ? BROWS.inner : col === 1 ? BROWS.middle : BROWS.outer);
  nodes.push({ id: `brow.warp.${s}`, type: 'warp', parent: 'turn.brows', rect, grid: { cols: 2, rows: 1 }, axes: ['brows.y', 'brows.angle'],
    keyforms: keys3.flatMap((y) => keys3.map((angle) => grid(2, 1, (u) => [0, -BROWS.lift * y + tilt(Math.round(2 * u)) * angle]))) });
}
for (const s of ['l', 'r']) {
  // blink: the whole eye folds onto its lower lid line (72 % down the lashes' box)
  const e = grow(R[`eye.lash.${s}`], 2);
  const close = (u, v) => [0, (0.72 - v) * e[3]];
  nodes.push({ id: `blink.${s}`, type: 'warp', parent: 'turn.eyes', rect: e, grid: { cols: 2, rows: 2 }, axes: ['eyes.open'], keyforms: [grid(2, 2, close), grid(2, 2, () => [0, 0])] });
  const i = R[`eye.iris.${s}`];
  nodes.push({ id: `gaze.${s}`, type: 'warp', parent: `blink.${s}`, rect: grow(i, 2), grid: { cols: 1, rows: 1 }, axes: ['gaze.x', 'gaze.y'],
    keyforms: keys3.flatMap((gx) => keys3.map((gy) => grid(1, 1, () => [gx * i[2] * 0.22, gy * i[3] * 0.12]))) });
  // arms swing outward at the shoulder; the greeting raises the arm and waves it
  const a = R[`arm.${s}`]; const sign = s === 'r' ? 1 : -1;
  const pivot = s === 'r' ? [a[0] + a[2] - 22, a[1] + 26] : [a[0] + 22, a[1] + 26];
  // positive angles turn clockwise on screen: the right clavicle (image left) lifts its outer end with a positive angle
  const neckBase = [W / 2 + sign * -18, pivot[1] - 6];
  nodes.push({ id: `clavicle.${s}`, type: 'bone', parent: 'torso', pivot: neckBase, axes: ['breath', `arm.${s}`],
    keyforms: [0, 1].flatMap((b) => ARM_KEYS.map((raise) => [sign * (CLAVICLE.breath * b + CLAVICLE.shrug * raise), 0, 0, 1, 1])) });
  nodes.push({ id: `shoulder.${s}`, type: 'bone', parent: `clavicle.${s}`, pivot, axes: [`arm.${s}`], keyforms: GREET.shoulder.map((deg) => [sign * deg, 0, 0, 1, 1]) });
  nodes.push({ id: `wave.${s}`, type: 'bone', parent: `shoulder.${s}`, pivot, axes: [`arm.${s}.wave`], keyforms: keys3.map((w) => [sign * 3 * w, 0, 0, 1, 1]) });
  // the arm's skeleton: upper arm from the shoulder, forearm from the elbow, hand from the wrist, fingers from the
  // knuckles; the physics chain of the arm writes the swings, the far segments swinging further (a whip)
  const { elbow, wrist, knuckles } = armJoints(s, pivot);
  nodes.push({ id: `upper.${s}`, type: 'bone', parent: `wave.${s}`, pivot, axes: [`arm.${s}.swing0`], keyforms: keys3.map((k) => [ARM_SWING[0] * k, 0, 0, 1, 1]) });
  // a joint's keyforms over the arm's raise, its wave and a physics swing
  const joint = (raise, wave, swing, share = 1) => raise.flatMap((bend) => keys3.flatMap((w) => keys3.map((k) => [share * (sign * (bend + wave * w) + swing * k), 0, 0, 1, 1])));
  // two helper bones at the elbow turn a third and two thirds of the way, so the skin bends around the joint instead
  // of collapsing in one blend
  for (const [id, share] of [[`elbow1.${s}`, 1 / 3], [`elbow2.${s}`, 2 / 3], [`elbow.${s}`, 1]]) nodes.push({ id, type: 'bone', parent: `upper.${s}`, pivot: elbow, axes: [`arm.${s}`, `arm.${s}.wave`, `arm.${s}.swing1`], keyforms: joint(GREET.elbow, GREET.waveFore, ARM_SWING[1], share) });
  nodes.push({ id: `wrist.${s}`, type: 'bone', parent: `elbow.${s}`, pivot: wrist, axes: [`arm.${s}`, `arm.${s}.wave`, `arm.${s}.swing2`], keyforms: joint(GREET.hand, GREET.waveHand, ARM_SWING[2]) });
  nodes.push({ id: `fingers.${s}`, type: 'bone', parent: `wrist.${s}`, pivot: knuckles, axes: [`arm.${s}.wave`, `arm.${s}.swing2`],
    keyforms: keys3.flatMap((w) => keys3.map((k) => [sign * GREET.waveFingers * w + ARM_SWING[3] * k, 0, 0, 1, 1])) });
}

const order = ['hair.back.c', 'hair.back.l', 'hair.back.r', 'collar.back', 'neck', 'ears', 'face', 'blush', 'clothing', 'arm.r', 'arm.l', 'eye.white.r', 'eye.iris.r', 'eye.light.r', 'eye.lash.r', 'eye.white.l', 'eye.iris.l', 'eye.light.l', 'eye.lash.l', 'nose', 'mouth', 'mouth.wide', 'mouth.round', 'brow.r', 'brow.l', 'hair.lock.r', 'hair.lock.l', 'hair.crown', 'hair.fringe.l', 'hair.fringe.r', 'hair.fringe.c'];
const parentOf = { blush: 'turn.blush', neck: 'torso', 'collar.back': 'torso', ears: 'turn.ears', face: 'jaw', clothing: 'torso', 'arm.r': 'wave.r', 'arm.l': 'wave.l', nose: 'turn.nose', mouth: 'mouth.warp', 'mouth.wide': 'mouth.warp.shape', 'mouth.round': 'mouth.warp.shape', 'brow.r': 'turn.brows', 'brow.l': 'turn.brows', 'hair.crown': 'turn.crown' };
for (const { id } of STRANDS) parentOf[id] = `bend.${id}`;
// each shine layer right above its part, under a bone that slides it against the turn and tilt
for (const id of shines) { order.splice(order.indexOf(id) + 1, 0, `${id}.shine`); parentOf[`${id}.shine`] = `shine.${id}`; }
const SHINE_SLIDE = [6, 3]; // canvas units at a full turn and tilt
nodes.push(...shines.map((id) => ({ id: `shine.${id}`, type: 'bone', parent: parentOf[id], pivot: [0, 0], axes: ['head.yaw', 'head.pitch'],
  keyforms: keys3.flatMap((yaw) => keys3.map((pitch) => [0, -SHINE_SLIDE[0] * yaw, SHINE_SLIDE[1] * pitch, 1, 1])) })));
for (const s of ['l', 'r']) Object.assign(parentOf, { [`brow.${s}`]: `brow.warp.${s}`, [`eye.light.${s}`]: `gaze.${s}`, [`eye.white.${s}`]: `blink.${s}`, [`eye.lash.${s}`]: `blink.${s}`, [`eye.iris.${s}`]: `gaze.${s}` });
const SHOULDER_REACH = [25, 75]; // canvas units around a shoulder pivot where the garment follows the clavicle
const shoulderAt = (side) => nodes.find((n) => n.id === `shoulder.${side}`).pivot;
const ARM_BLEND = [0.04, 0.15]; // the shoulder (top of the arm layer) on its clavicle, no shift against the torso
// each arm vertex follows its segment's bone, blending over a band around each joint (fractions of the layer's height);
// the elbow's band runs through its two helper bones; the sleeve's underside also holds on to the torso at the armpit,
// so a raised arm stretches the sleeve from the body instead of opening a gap under it
const ARMPIT = { r: [166, 352], l: [346, 352], reach: [12, 62] };
const armBind = (s) => {
  const r = R[`arm.${s}`], v = (id) => (nodes.find((n) => n.id === id).pivot[1] - r[1]) / r[3];
  const e = v(`elbow.${s}`), w = v(`wrist.${s}`), f = v(`fingers.${s}`), J = 0.06, H = 0.065, F = 0.025;
  const cuts = [[e - J, e - J / 3], [e - J / 3, e + J / 3], [e + J / 3, e + J]];
  return [[`clavicle.${s}`, { fade: ARM_BLEND }], [`upper.${s}`, { grow: ARM_BLEND, fade: cuts[0] }],
    [`elbow1.${s}`, { grow: cuts[0], fade: cuts[1] }], [`elbow2.${s}`, { grow: cuts[1], fade: cuts[2] }],
    [`elbow.${s}`, { grow: cuts[2], fade: [w - H, w + H] }], [`wrist.${s}`, { grow: [w - H, w + H], fade: [f - F, f + F] }], [`fingers.${s}`, { grow: [f - F, f + F] }],
    ['torso', { near: [...ARMPIT[s], ...ARMPIT.reach] }]];
};
const rig = {
  schemaVersion: 'robla-avatar-v2', id: 'robla-debug-bust', name: 'Debug bust (generated layers)', canvas: { width: W, height: H },
  atlas: { file: 'atlas.png', width: 1, height: 1 }, parameters, nodes, parallax,
  layers: order.map((id, n) => ({ id, parent: parentOf[id], order: n, rect: R[id], ...(parallaxOf(id) ? { parallax: parallaxOf(id) } : {}),
    ...(id.startsWith('eye.iris') ? { clip: id.replace('iris', 'white') } : {}),
    ...(id.startsWith('eye.light') ? { clip: id.replace('light', 'white'), bind: [[`gaze.${id.slice(-1)}`, 1], [`blink.${id.slice(-1)}`, 1]] } : {}),
    ...(id.endsWith('.shine') ? { clip: id.slice(0, -'.shine'.length) } : {}),
    // the shoulder belongs to the torso, the arm to its bone: the binding blends down the arm
    ...(id.startsWith('arm.') ? { bind: armBind(id.slice(-1)) } : {}),
    // the garment follows the torso and, around each shoulder, its clavicle
    ...(id === 'clothing' || id === 'collar.back' ? { bind: [['torso', 'rest'], ...['r', 'l'].map((side) => [`clavicle.${side}`, { near: [...shoulderAt(side), ...SHOULDER_REACH] }])] } : {}),
    ...(id === 'blush' ? { clip: 'face', opacity: { axes: ['blush'], keyforms: [[0.75], [1]] } } : {}),
    ...(id.startsWith('mouth') ? { opacity: mouthShown(id) } : {}),
    ...(id === 'mouth' ? { frames: { default: [0, 0, 1, 1], half: [0, 0, 1, 1], open: [0, 0, 1, 1] }, frameSwitch: { parameter: 'mouth.open', steps: [[0.15, 'half'], [0.455, 'open']] } } : { frames: { default: [0, 0, 1, 1] } }) })),
  physics: [...STRANDS.map(({ id, chain: [segments, length, stiffness, damping, wind] }) => ({ id,
    inputs: [{ parameter: 'head.yaw', type: 'x', weight: 50 }, { parameter: 'head.roll', type: 'angle', weight: 10 }, { parameter: 'head.pitch', type: 'y', weight: -20 }],
    chain: { segments, length, stiffness, damping, wind },
    outputs: [{ parameter: `${id}.sway`, type: 'angle', segment: 0, scale: 0.05 }, { parameter: `${id}.tip`, type: 'angle', segment: segments - 1, scale: 0.05 }] })),
    // the arms hang from the torso: its turn, lean and breath swing them, each segment lagging behind the one above
    ...['r', 'l'].map((s) => ({ id: `arm.${s}`,
      inputs: [{ parameter: `arm.${s}.wave`, type: 'x', weight: 20 }, { parameter: 'body.yaw', type: 'x', weight: 40 }, { parameter: 'head.yaw', type: 'x', weight: 12 }, { parameter: 'head.roll', type: 'angle', weight: 8 }, { parameter: 'breath', type: 'y', weight: -8 }],
      chain: { segments: 3, length: 70, stiffness: 18, damping: 0.14, wind: 0 },
      outputs: [0, 1, 2].map((k) => ({ parameter: `arm.${s}.swing${k}`, type: 'angle', segment: k, scale: 0.05 })) }))],
};
const skin = readSkin(rig, SKIN);
/**
 * The arms lie under the blouse and over the skirt: the whole garment is drawn under them, and a copy of its packed
 * layer (same mesh, binding and parallax, so the two never part) that ends at the top of the belt is drawn above them.
 */
function withBlouseFront({ avatar, atlas }) {
  const clothing = avatar.layers.find((layer) => layer.id === 'clothing');
  const [fx, fy, fw, fh] = clothing.frames.default, gap = 8;
  const BELT_FROM = 0.45, RUN = 6, SMOOTH = 4; // share of the garment's height, atlas pixels
  const navy = (x, y) => { const [r, g, b, alpha] = atlas.data.subarray(4 * ((fy + y) * atlas.width + fx + x), 4 * ((fy + y) * atlas.width + fx + x) + 4); return alpha > 100 && b > r + 14 && r < 125 && g < 130; };
  // the top of the belt in each column: the first run of navy below the blouse
  const found = Array.from({ length: fw }, (_, x) => { for (let y = Math.round(fh * BELT_FROM), run = 0; y < fh; y++) { run = navy(x, y) ? run + 1 : 0; if (run === RUN) return y - RUN + 1; } return null; });
  const known = found.flatMap((y, x) => (y === null ? [] : [x]));
  const filled = found.map((y, x) => y ?? found[known.reduce((best, k) => (Math.abs(k - x) < Math.abs(best - x) ? k : best))]);
  // the belt is lowest at the centre; past its ends the first navy is the flaring skirt's side, which stays below
  const lowest = Math.max(...filled.slice(Math.round(fw * 0.35), Math.round(fw * 0.65))) + SMOOTH;
  const belt = filled.map((_, x) => { const near = filled.slice(Math.max(0, x - SMOOTH), x + SMOOTH + 1).sort((a, b) => a - b); return Math.min(lowest, near[near.length >> 1]); });
  const top = atlas.height + gap, height = top + fh + gap;
  const data = new Uint8Array(atlas.width * height * 4);
  data.set(atlas.data);
  for (let x = 0; x < fw; x++) for (let y = 0; y <= belt[x]; y++) { const from = 4 * ((fy + y) * atlas.width + fx + x); data.set(atlas.data.subarray(from, from + 4), 4 * ((top + y) * atlas.width + fx + x)); }
  const layers = [...avatar.layers];
  layers.splice(layers.findIndex((layer) => layer.id === 'arm.l') + 1, 0, { ...clothing, id: 'blouse.front', frames: { default: [fx, top, fw, fh] } });
  return {
    avatar: { ...avatar, atlas: { ...avatar.atlas, height }, layers: layers.map((layer, order) => ({ ...layer, order })) },
    atlas: { width: atlas.width, height, data },
  };
}
/** The brows show through the fringe, so the mood reads: a translucent copy of each packed brow is drawn on top. */
function withBrowsThrough({ avatar, atlas }) {
  const THROUGH = 0.3;
  const copies = avatar.layers.filter((layer) => layer.id.startsWith('brow.'))
    .map((layer) => ({ ...layer, id: `${layer.id}.through`, opacity: { axes: [], keyforms: [[THROUGH]] } }));
  return { avatar: { ...avatar, layers: [...avatar.layers, ...copies].map((layer, order) => ({ ...layer, order })) }, atlas };
}
const { avatar, atlas } = withBrowsThrough(withBlouseFront(packAvatar({ rig, skin, scale: BODY })));
/** The atlas resampled to a smaller size: each texel averages the area it covers, in premultiplied alpha, so
 * the colour of transparent pixels never bleeds into the edges. */
function scaled({ width, height, data }, w, h) {
  const sx = width / w, sy = height / h, out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = x * sx, x1 = x0 + sx, y0 = y * sy, y1 = y0 + sy;
    let r = 0, g = 0, b = 0, a = 0, area = 0;
    for (let v = Math.floor(y0); v < Math.min(height, Math.ceil(y1)); v++) for (let u = Math.floor(x0); u < Math.min(width, Math.ceil(x1)); u++) {
      const cover = (Math.min(x1, u + 1) - Math.max(x0, u)) * (Math.min(y1, v + 1) - Math.max(y0, v));
      const at = 4 * (v * width + u), alpha = data[at + 3] * cover;
      r += data[at] * alpha; g += data[at + 1] * alpha; b += data[at + 2] * alpha; a += alpha; area += cover;
    }
    const at = 4 * (y * w + x);
    if (a > 0) out.set([r / a, g / a, b / a, a / area].map(Math.round), at);
  }
  return { width: w, height: h, data: out };
}
// the avatar ships lossless WebP atlases, under half the PNG's size; the PNGs stay beside them
function writeAtlas(name, image) {
  writeFileSync(join(OUT, `${name}.png`), encodePng(image));
  execFileSync(process.env.FFMPEG ?? 'ffmpeg-7.1', ['-v', 'error', '-y', '-i', join(OUT, `${name}.png`),
    '-c:v', 'libwebp', '-lossless', '1', '-compression_level', '6', '-pix_fmt', 'bgra', join(OUT, `${name}.webp`)]);
  return { file: `${name}.webp`, width: image.width, height: image.height };
}
// smaller atlases for smaller inserts: the page loads the one that fits its size on screen
const VARIANT_WIDTHS = [1536, 1024, 640];
const full = { ...writeAtlas('atlas', atlas), density: BODY };
const variants = VARIANT_WIDTHS.map((width) => ({
  ...writeAtlas(`atlas-${width}`, scaled(atlas, width, Math.round(atlas.height * width / atlas.width))),
  density: BODY * width / atlas.width,
}));
writeFileSync(join(OUT, 'avatar.json'), JSON.stringify({ ...avatar, atlas: { ...full, variants } }));
console.log(`atlas ${atlas.width}x${atlas.height}, ${avatar.layers.reduce((n, l) => n + l.mesh.vertices.length, 0)} vertices`);
