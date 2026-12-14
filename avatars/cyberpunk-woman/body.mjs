// The body of the Cyberpunk Woman at rest with her arms relaxed at her sides: the rest frame (the master with both
// relaxed-arm edits), the torso (the frame where it shows, the edit without arms where the arms hide it, the neck under
// the jaw from its own edit), both arms and the neon glows.
import { featherMask, insidePolygon, keep } from '../tools/cut.mjs';
import { blendIn, cutLayer, maskMath, matchTone, polygonMask, regionMask, soften } from '../tools/human-cut.mjs';
import { dropSpecks } from '../tools/layers.mjs';
import { ARMS, BODY, GLOW, MASTER_ARMS, NECK } from './geometry.mjs';

const isNeon = ([r, g, b, a]) => a > 0 && r > 200 && b > 110 && g < 140 && r - g > 110;
const studioAt = (image, i) => image.data[i + 3] < 128 || Math.min(image.data[i], image.data[i + 1], image.data[i + 2]) > 236;
/** Where an edit on the studio white draws the figure. */
const drawn = (image) => regionMask(image, (x, y) => !studioAt(image, (y * image.width + x) * 4));
/** Where an image is solid, without the light fringe of its outline (light pixels within 3 px of the studio). */
const solid = (image) => {
  let near = soften(maskMath((d) => 1 - d, drawn(image)), 3, 0);
  return regionMask(image, (x, y) => {
    let i = (y * image.width + x) * 4;
    let light = Math.min(image.data[i], image.data[i + 1], image.data[i + 2]) > 215;
    return !studioAt(image, i) && !(light && near.data[i]);
  });
};
/** Below this row her thighs beside her hands: the frame's outline holds there. */
const HIPS = 2300;
/** Closed over small gaps (a zipper's light teeth read as studio). */
const closed = (mask, px) => soften(soften(mask, px, 0), -px, 0);

/**
 * The rest frame: the master with each relaxed-arm edit inside that side's relaxed arm and, where the master shows the
 * figure, inside its master arm (grown 6 px), the edit's studio white left out (closed over the light zipper teeth and
 * rivets). Past the master's outline the edit adds nothing but the arm. The edit without arms was made on this frame
 * (S5b, without that closing and that limit).
 * @param {any} master
 * @param {Record<string, any>} edits
 */
export function restFrame(master, edits) {
  let frame = master;
  let figure = soften(regionMask(master, (x, y) => master.data[(y * master.width + x) * 4 + 3] > 127), 2, 0);
  for (let side of ['r', 'l']) {
    let edit = edits[`arm-${side}-relaxed`];
    let masterArm = maskMath((a, f) => a * f, soften(polygonMask(master, MASTER_ARMS[side]), 6, 0), figure);
    let region = maskMath(Math.max, masterArm, soften(polygonMask(master, ARMS[side].shape), 6, 0));
    frame = blendIn(frame, cutLayer(edit, soften(closed(drawn(edit), 3), -1, 0)), region);
  }
  return frame;
}

/**
 * @param {any} frame the rest frame
 * @param {Record<string, any>} edits
 * @param {Int32Array} jaw the master's jaw line
 */
export function cutBody(frame, edits, jaw) {
  let size = frame;
  // The arms: each relaxed-arm edit inside its arm's outline, 1 px in from the studio's fringe.
  let armMasks = Object.fromEntries(['r', 'l'].map((side) => {
    let edit = edits[`arm-${side}-relaxed`];
    return [side, maskMath((p, s) => p * s, polygonMask(size, ARMS[side].shape), soften(closed(solid(edit), 3), -1, 0))];
  }));
  let arms = Object.fromEntries(['r', 'l'].map((side) => [`arm.${side}`, dropSpecks(cutLayer(edits[`arm-${side}-relaxed`], armMasks[side]))]));

  // The torso: under the arms the edit without arms, elsewhere the frame; its outline the edit's where it paints, the
  // frame's elsewhere. Under an arm means within its outline closed over the gaps between the fingers and beside the
  // cuffs, grown a little under its edges, and above her hips: beside her hands the frame shows where her thighs end
  // (the edit draws her hips wider), so a moving hand uncovers the studio there.
  let bare = edits['torso-under-relaxed-arms'];
  let hidden = maskMath((a, y) => a * y, soften(closed(maskMath(Math.max, armMasks.r, armMasks.l), 16), 4, 4), soften(regionMask(size, (x, y) => y < HIPS), 0, 8));
  let torso = blendIn(frame, bare, hidden);
  // The neck under the jaw (hidden by the chin): the edit with the head taken away, toned to the frame's neck just
  // below the chin, in the chin's shade; from the jaw line down the frame's own neck.
  let neck = regionMask(size, (x, y) => x >= NECK.columns[0] && x <= NECK.columns[1] && y >= NECK.top && y < jaw[x] + 8);
  let underChin = regionMask(size, (x, y) => x >= NECK.columns[0] && x <= NECK.columns[1] && y >= NECK.top && y < jaw[x] + 2);
  // The tone's reference: the frame's neck skin below the chin, not the hair beside it.
  let belowChin = regionMask(size, (x, y) => {
    let [r, g, b] = frame.data.subarray((y * size.width + x) * 4, (y * size.width + x) * 4 + 3);
    return y > jaw[x] + 4 && y < jaw[x] + 60 && x >= NECK.sides[0] && x <= NECK.sides[1] && r - b > 30 && g > 0.5 * r;
  });
  // Only the edit's neck: beside it the edit shows its studio and collar, which toned to skin turn orange.
  let neckEdit = edits['neck-under-jaw'];
  let neckSkin = regionMask(size, (x, y) => {
    let [r, g, b, a] = neckEdit.data.subarray((y * size.width + x) * 4, (y * size.width + x) * 4 + 4);
    return a > 128 && r > g && g > b && r - b > 30 && Math.min(r, g, b) < 200;
  });
  let underChinSkin = maskMath((u, k) => u * k, soften(underChin, 0, 4), soften(neckSkin, -3, 4));
  torso = blendIn(torso, matchTone(neckEdit, frame, belowChin, 24), underChinSkin);
  let frameOutline = maskMath((f, r, l) => f * (1 - r) * (1 - l), regionMask(size, (x, y) => frame.data[(y * size.width + x) * 4 + 3] > 8), armMasks.r, armMasks.l);
  let editOutline = soften(closed(solid(bare), 3), -1, 0);
  // Where the master's arms were (grown 14 px), the edit without arms sets the outline: there the frame shows the
  // relaxed-arm edits' surroundings or slivers of the master's arms, and beside her right forearm the arm edit draws a
  // spike of jacket hem where the edit without arms shows the studio.
  let masterArms = maskMath(Math.max, ...['r', 'l'].map((side) => soften(polygonMask(size, MASTER_ARMS[side]), 14, 0)));
  frameOutline = maskMath((f, m, e) => f * (1 - m * (1 - e)), frameOutline, masterArms, editOutline);
  let outline = maskMath((h, e, f) => h * e + (1 - h) * f, hidden, editOutline, frameOutline);
  let torsoMask = maskMath((b, o) => b * o, soften(polygonMask(size, BODY), 0, 3), outline);
  // Under the jaw the neck narrows to its own width, its sides soft: a turned head uncovers neck, never a straight edge.
  let neckWidth = soften(regionMask(size, (x) => x >= NECK.sides[0] && x <= NECK.sides[1]), 0, 28);
  torsoMask = maskMath((t, w, n) => (n ? t * w : t), torsoMask, neckWidth, neck);
  // Pieces of the hem the arm edits left beside a cuff, cut off from the jacket, go.
  let torsoImage = dropSpecks(cutLayer(torso, torsoMask), 1500);

  // The neon: an added glow over the implant and visor (with the head) and the chevrons (with the body).
  let glow = (inside) => {
    let shape = keep(frame, (x, y, rgba) => isNeon(rgba) && inside(x, y));
    let bloom = featherMask(shape, {
      offset: 3,
      feather: 9,
      channel: 3,
    });
    let data = new Uint8Array(frame.data.length);
    for (let i = 0; i < data.length; i += 4) data.set([255, 70, 190, bloom.data[i]], i);
    return { ...frame, data };
  };
  let [implant, visor, ...chevrons] = GLOW.map((points) => insidePolygon(points));
  let glows = {
    face: glow((x, y) => implant(x, y) && y < jaw[x]),
    visor: glow(visor),
    body: glow((x, y) => chevrons.some((inside) => inside(x, y)) || (implant(x, y) && y >= jaw[x])),
  };

  return {
    torso: torsoImage,
    ...arms,
    glows,
  };
}
