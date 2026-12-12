// The hair of the Cyberpunk Woman: the back hair (behind head, neck and body), the masses in front of the face (crown,
// her right side swept back, her left side down past the cheek) and every pink strand of them as its own layer.
import { blendIn, cutLayer, differs, ellipseMask, maskMath, polygonMask, regionMask, soften, strandMasks } from '../tools/human-cut.mjs';
import { BODY, EAR, HAIR, HEAD, IMPLANT } from './geometry.mjs';

/** The face inside its outline, where dark pixels are eyes, brows and lashes, never hair. */
const FACE_CORE = [846, 690, 200, 285];
const isPink = ([r, g, b]) => r > 95 && r - Math.max(g, b) > 45 && g < 0.5 * r;
const isDark = ([r, g, b]) => 0.3 * r + 0.59 * g + 0.11 * b < 72;

/** The masses' roots and tips (the line each bends along), sway in canvas units, and stiffness. */
const MASSES = {
  crown: {
    root: [760, 110],
    tip: [1150, 330],
    swing: 10,
    stiffness: 16,
  },
  swept: {
    root: [650, 290],
    tip: [430, 520],
    swing: 12,
    stiffness: 14,
  },
  side: {
    root: [1100, 300],
    tip: [1300, 950],
    swing: 14,
    stiffness: 11,
    near: [330, 540],
  },
};

/**
 * Where her hair is: what the hairless edit changed, and her dark and pink locks outside the face; never the ear, the
 * hoop, the shaved temple with the implant or the body.
 * @param {any} plain the master without the visor
 * @param {Record<string, any>} edits
 */
export function hairMask(plain, edits) {
  let size = plain;
  let region = polygonMask(size, HAIR.back);
  let changed = differs(plain, edits.hairless, 45);
  let core = ellipseMask(size, FACE_CORE);
  let ear = maskMath(Math.max, soften(polygonMask(size, EAR.shape), 4, 0), ellipseMask(size, EAR.hoop));
  let body = polygonMask(size, BODY);
  // The hair fades out over the temple's edge instead of ending in a straight cut.
  let implant = soften(polygonMask(size, IMPLANT), 0, 40);
  let hard = regionMask(size, (x, y) => {
    let i = (y * size.width + x) * 4;
    if (!region.data[i] || ear.data[i] || body.data[i] || plain.data[i + 3] < 128) return false;
    let rgba = plain.data.subarray(i, i + 4);
    return changed.data[i] > 0 || (!core.data[i] && (isDark(rgba) || isPink(rgba)));
  });
  // Closed over the small gaps where her dark hair matches the shaved scalp under it.
  let closed = soften(soften(hard, 5, 0), -5, 0);
  return maskMath((h, t) => h * (1 - t), soften(closed, 0, 3), implant);
}

const pointsOf = (mask) => {
  let points = [];
  for (let i = 0; i < mask.data.length; i += 4) if (mask.data[i] > 160) points.push([(i / 4) % mask.width, Math.floor(i / 4 / mask.width)]);
  return points;
};

/** Pink strands as hair parts: each bends from its top end to the end farthest from it. */
const strandParts = (plain, region, prefix, settings) => strandMasks(plain, region, isPink, {
  join: 2,
  minArea: 400,
  count: 16,
  grow: 2,
  feather: 3,
}).map((mask, n) => {
  let points = pointsOf(mask);
  let root = points.reduce((top, p) => (p[1] < top[1] ? p : top));
  let tip = points.reduce((far, p) => (Math.hypot(p[0] - root[0], p[1] - root[1]) > Math.hypot(far[0] - root[0], far[1] - root[1]) ? p : far));
  let reach = Math.hypot(tip[0] - HEAD.center[0], tip[1] - HEAD.center[1]);
  return {
    id: `${prefix}${n + 1}`,
    mask,
    image: cutLayer(plain, mask),
    root,
    tip,
    swing: 14,
    stiffness: 11 + (n % 3) * 3,
    strand: true,
    ...settings,
    ...(reach > 420 && { near: [330, 540] }),
  };
});

/**
 * @param {any} plain the master without the visor
 * @param {Record<string, any>} edits
 * @param {any} hair hairMask
 * @param {any} master
 * @param {any} face the face layer's mask: the back hair under it is the edit's
 */
export function cutHair(plain, edits, hair, master, face) {
  let size = plain;
  // Every hair pixel over the head belongs to the front: its masses share it by their regions' feathered weights.
  let zone = maskMath((h, z) => h * z, hair, soften(polygonMask(size, HAIR.front), 0, 30));
  let regions = Object.keys(MASSES).map((id) => soften(polygonMask(size, HAIR[id]), 0, 60));
  let masses = Object.fromEntries(Object.keys(MASSES).map((id, n) => [id, maskMath((z, ...weights) => {
    let sum = weights.reduce((a, b) => a + b, 0);
    return sum ? (z * weights[n]) / sum : 0;
  }, zone, ...regions)]));
  let front = zone;
  let frontHard = maskMath((a) => (a > 0.5 ? 1 : 0), front);
  let frontCore = soften(frontHard, -40, 24);
  let shown = maskMath((h, f, c) => h * (1 - f) * (1 - c), hair, frontCore, face);
  let shownHard = maskMath((a) => (a > 0.5 ? 1 : 0), shown);

  let frontStrands = strandParts(plain, frontHard, 'strand', {
    depth: [7, 14, 5],
  });
  let backStrands = strandParts(plain, shownHard, 'strand.back', {
    behind: true,
    swing: 12,
  });
  let unpinked = edits['hair-nopink'];
  let under = (strands) => maskMath(Math.max, ...strands.map(({ mask }) => soften(mask, 3, 4)));
  let massImage = blendIn(plain, unpinked, under(frontStrands));

  let parts = Object.entries(MASSES).map(([id, { near, ...line }]) => ({
    id,
    image: cutLayer(massImage, masses[id]),
    ...line,
    ...(near && { near }),
  }));
  parts.push(...frontStrands.map(({ mask, ...part }) => part));

  // The back hair: the master's where it shows past the front masses and the face, the edit's hair seen from behind
  // under them and the ear's side without the ear; as far as the master's silhouette reaches.
  let earZone = soften(maskMath(Math.max, polygonMask(size, EAR.shape), ellipseMask(size, EAR.hoop)), 16, 12);
  let hairBack = edits['hair-back'];
  let back = blendIn(plain, hairBack, soften(regionMask(size, (x, y) => {
    let i = (y * size.width + x) * 4;
    return Math.min(hairBack.data[i], hairBack.data[i + 1], hairBack.data[i + 2]) < 236;
  }), -4, 8));
  back = blendIn(back, edits['ear-off'], earZone);
  back = blendIn(back, plain, shown);
  back = blendIn(back, unpinked, maskMath((u, s) => u * s, under(backStrands), shown));
  let silhouette = regionMask(size, (x, y) => master.data[(y * size.width + x) * 4 + 3] > 0);
  let backMask = maskMath((s, p) => s * p, silhouette, soften(polygonMask(size, HAIR.back), 0, 30));
  let backImage = cutLayer(back, backMask);
  for (let i = 3; i < backImage.data.length; i += 4) backImage.data[i] = Math.min(backImage.data[i], master.data[i]);
  parts.push(...backStrands.map(({ mask, ...part }) => part));

  return {
    back: {
      image: backImage,
      root: [855, 160],
      tip: [855, 1150],
      swing: 8,
      near: [330, 540],
    },
    parts,
  };
}
