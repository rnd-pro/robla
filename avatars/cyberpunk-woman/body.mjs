// The body of the Cyberpunk Woman: torso (with the neck carried up under the jaw), both arms at rest, the gesture arms
// and the neon glows.
import { featherMask, insidePolygon, keep } from '../tools/cut.mjs';
import { blendIn, carryUp, cutLayer, maskMath, polygonMask, regionMask, soften } from '../tools/human-cut.mjs';
import { ARMS, BODY, GLOW, NECK, TORSO } from './geometry.mjs';

/** The jacket's body between the sleeves, reaching a little under them: the torso keeps it when an arm moves. */
const CORE = [[300, 1140], [1428, 1140], [1405, 1700], [1415, 2592], [313, 2592], [323, 1700]];

/** Each gesture arm as its edit draws it, shoulder to fingertips. */
const POSES = {
  'arm-r-mid': [
    [140, 1240], [215, 1240], [300, 1250], [345, 1330], [345, 1500], [345, 1790], [440, 1776], [475, 1776], [545, 1718],
    [612, 1676], [700, 1645], [770, 1650], [805, 1700], [815, 1770], [815, 1850], [795, 1900], [700, 1918], [640, 1934],
    [560, 1945], [480, 1950], [430, 1955], [330, 2010], [280, 2040], [170, 2070], [90, 2070], [50, 2010], [45, 1800],
    [90, 1600], [130, 1340],
  ],
  'arm-r-raised': [
    [171, 1300], [215, 1240], [300, 1250], [345, 1300], [364, 1321], [372, 1440], [400, 1457],
    [440, 1470], [460, 1530], [430, 1600], [393, 1640], [371, 1700], [357, 1740], [330, 1860], [300, 1960], [214, 2064],
    [140, 2095], [80, 2090], [43, 1990], [43, 1850], [70, 1650], [110, 1480], [140, 1330],
  ],
  'arm-l-open': [
    [1428, 1250], [1513, 1240], [1530, 1364], [1599, 1579], [1664, 1807], [1664, 1950], [1614, 2007], [1528, 2164],
    [1499, 2150], [1442, 2150], [1371, 2179], [1271, 2207], [1221, 2179], [1199, 2121], [1214, 2100], [1299, 2079],
    [1356, 2021], [1380, 1990], [1364, 1950], [1364, 1700], [1380, 1330],
  ],
};

/** Above this row the vest's bare arms lie under her sleeves; below it, under her hands. */
const SLEEVE_END = 1750;
/** Below this row the sleeves' cuffs hang beside the jacket's hem. */
const HEM_TOP = 1900;

const alphaOf = (image) => regionMask(image, (x, y) => image.data[(y * image.width + x) * 4 + 3] > 250);
const isNeon = ([r, g, b, a]) => a > 0 && r > 200 && b > 110 && g < 140 && r - g > 110;
const notWhite = (image) => regionMask(image, (x, y) => {
  let i = (y * image.width + x) * 4;
  return Math.min(image.data[i], image.data[i + 1], image.data[i + 2]) < 228;
});

/**
 * @param {any} master
 * @param {Record<string, any>} edits
 * @param {Int32Array} jaw the master's jaw line
 */
export function cutBody(master, edits, jaw) {
  let size = master;
  let bare = edits['torso-no-arms'];
  // An arm in its region: where the torso under it is her black top, only what differs from the top (the gaps between
  // the fingers show the top, and stay with the torso).
  let armOf = (image, shape) => {
    let onTop = regionMask(size, (x, y) => {
      let i = (y * size.width + x) * 4;
      return bare.data[i] + bare.data[i + 1] + bare.data[i + 2] < 120 && Math.hypot(image.data[i] - bare.data[i], image.data[i + 1] - bare.data[i + 1], image.data[i + 2] - bare.data[i + 2]) < 26;
    });
    return soften(soften(maskMath((p, t) => p * (1 - t), polygonMask(size, shape), onTop), 4, 0), -4, 0);
  };
  // What the master shows beside the jacket's hem where the edit without arms shows the studio (a cuff's zipper pull
  // past the sleeve's outline) belongs to the arm: it moves with it and leaves with it.
  let core = polygonMask(size, CORE);
  let besideHem = soften(maskMath((w, c, a) => (1 - w) * (1 - c) * a, notWhite(bare), soften(core, -60, 0), regionMask(size, (x, y) => master.data[(y * size.width + x) * 4 + 3] > 8)), 2, 0);
  let arms = Object.fromEntries(['r', 'l'].map((side) => [side, maskMath(Math.max, armOf(master, ARMS[side].shape), regionMask(size, (x, y) => y > HEM_TOP && (side === 'r' ? x < TORSO.center : x >= TORSO.center) && besideHem.data[(y * size.width + x) * 4] > 0))]));
  let armsHard = maskMath(Math.max, arms.r, arms.l);

  // Under the hands and forearms the edit without arms shows the jacket, top and belt. Its vest is sleeveless: where it
  // shows a bare upper arm the torso keeps the master's sleeve, so an arm that moves never uncovers skin at the
  // shoulder (lower down the master has her hands there).
  let skinOfBare = (x, y) => {
    let i = (y * size.width + x) * 4;
    let [r, g, b] = bare.data.subarray(i, i + 3);
    return r > 120 && g > 70 && r - b > 30 && r < 245;
  };
  let bareSkin = soften(regionMask(size, (x, y) => y < SLEEVE_END && skinOfBare(x, y)), 12, 8);
  // Lower down its hands hang beside the jacket: with an arm raised there is nothing there but the background.
  let bareHands = soften(regionMask(size, (x, y) => y >= SLEEVE_END && (x < 480 || x > 1248) && skinOfBare(x, y)), 12, 4);
  // Inside the jacket's body nothing is studio white (a zipper's teeth may be as light).
  let under = maskMath((a, w, c, k) => a * Math.max(w, c) * (1 - k), soften(maskMath((a, c) => a * c, armsHard, core), 6, 12), soften(notWhite(bare), -6, 6), soften(core, -150, 0), bareSkin);
  let torso = blendIn(master, bare, under);
  let neck = regionMask(size, (x, y) => x >= NECK.columns[0] && x <= NECK.columns[1] && y >= NECK.top && y < jaw[x] + 8);
  torso = carryUp(torso, neck, (x) => (x >= NECK.columns[0] && x <= NECK.columns[1] ? jaw[x] : null), {
    gap: 14,
    blur: 5,
  });
  // Past the jacket's sides the arms are their own: the torso keeps only what lies under the sleeves' inner edges.
  let outer = maskMath((a, c) => a * (1 - c), armsHard, soften(core, 30, 0));
  // Under an arm where the edit without arms shows the studio, the torso ends: a raised arm uncovers the background.
  let beside = maskMath((a, w) => a * (1 - w), armsHard, soften(notWhite(bare), 2, 4));
  let torsoMask = maskMath((b, o, h, s) => b * (1 - o) * (1 - h) * (1 - s), soften(polygonMask(size, BODY), 0, 3), outer, bareHands, beside);
  // Under the jaw the neck narrows to its own width, its sides soft: a turned head uncovers neck, never a straight edge.
  let neckWidth = soften(regionMask(size, (x) => x >= NECK.sides[0] && x <= NECK.sides[1]), 0, 28);
  torsoMask = maskMath((t, w, n) => (n ? t * w : t), torsoMask, neckWidth, neck);
  let torsoImage = cutLayer(torso, torsoMask);

  let rest = Object.fromEntries(['r', 'l'].map((side) => [`arm.${side}`, cutLayer(master, soften(arms[side], 0, 3))]));

  // A gesture arm stays inside the master's silhouette, grown a little: the edit's white around it never shows.
  let figure = soften(alphaOf(master), 8, 0);
  let poses = Object.fromEntries(Object.entries(POSES).map(([step, shape]) => {
    let image = edits[step];
    let mask = maskMath((p, w, a, f) => p * w * a * f, soften(armOf(image, shape), 0, 3), soften(notWhite(image), -1, 2), alphaOf(image), figure);
    return [step, cutLayer(image, mask)];
  }));

  // The neon: an added glow over the implant and visor (with the head) and the chevrons (with the body).
  let glow = (inside) => {
    let shape = keep(master, (x, y, rgba) => isNeon(rgba) && inside(x, y));
    let bloom = featherMask(shape, {
      offset: 3,
      feather: 9,
      channel: 3,
    });
    let data = new Uint8Array(master.data.length);
    for (let i = 0; i < data.length; i += 4) data.set([255, 70, 190, bloom.data[i]], i);
    return { ...master, data };
  };
  let [implant, visor, ...chevrons] = GLOW.map((points) => insidePolygon(points));
  let glows = {
    face: glow((x, y) => implant(x, y) && y < jaw[x]),
    visor: glow(visor),
    body: glow((x, y) => chevrons.some((inside) => inside(x, y)) || (implant(x, y) && y >= jaw[x])),
  };

  return {
    torso: torsoImage,
    ...rest,
    poses,
    glows,
  };
}
