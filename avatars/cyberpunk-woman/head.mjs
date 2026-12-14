// The head of the Cyberpunk Woman cut into its parts: the face base (scalp, skin, implant; eyes closed, brows and nose
// painted out under their own layers), eyes, brows, nose, mouth frames, ear and hoop, visor. Visible pixels come from the
// master; each edit only fills what a part hides: the white under the iris and the iris under the lids too.
import { smooth } from '../tools/rig-nodes.mjs';
import { alphaMask, blendIn, blurLayer, cutLayer, ellipseMask, eyeFromEdits, maskMath, matchTone, polygonMask, regionMask, soften, unmixLayer } from '../tools/human-cut.mjs';
import { BROWS, EAR, EYES, FACE, FOREHEAD, JAW, MOUTH, NOSE, VISOR, VISOR_MOUNT } from './geometry.mjs';

const blank = ({ width, height }) => ({ width, height, data: new Uint8Array(width * height * 4) });

/** A hard mask below or above a line given per column. */
const belowLine = (size, line, offset = 0) => regionMask(size, (x, y) => y > line[x] + offset);

/**
 * The master with the visor taken off: what every head part is cut from, so no part carries a piece of the glass.
 * @param {any} master
 * @param {Record<string, any>} edits
 */
export function withoutVisor(master, edits) {
  return blendIn(master, edits['visor-off'], soften(polygonMask(master, VISOR), 14, 18));
}

/**
 * The jaw line per column, dropped by `drop` under the chin (an open mouth), the drop fading out toward the jaw's
 * corners.
 */
export function jawLine(width, drop = 0) {
  let line = new Int32Array(width);
  let fade = (x) => smooth(690, 790, x) * (1 - smooth(960, 1050, x));
  for (let x = 0; x < width; x += 1) {
    let next = JAW.findIndex(([px]) => px >= x);
    let [[x0, y0], [x1, y1]] = next <= 0 ? [JAW[0], JAW[0]] : [JAW[next - 1], JAW[next]];
    let y = next < 0 ? JAW.at(-1)[1] : x1 === x0 ? y0 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    line[x] = Math.round(y + drop * fade(x));
  }
  return line;
}

/** Where an eye's white is the edit without the iris: its cover circles, feathered outward. */
export const eyeCover = (size, side) => soften(maskMath(Math.max, ...EYES[side].cover.map(([x, y, r]) => ellipseMask(size, [x, y, r, r]))), 0, 3);

/** The lids around an eye's opening, with the liner's wing: what moves in a blink (hard mask). */
export const lidReach = (size, opening, wing) => maskMath(Math.max, soften(polygonMask(size, opening), 16, 0), soften(polygonMask(size, wing), 4, 0));

/**
 * @param {any} master
 * @param {Record<string, any>} edits
 * @param {any} hair the mask of her hair (grayscale)
 */
export function cutHead(master, edits, hair) {
  let plain = withoutVisor(master, edits);
  let size = master;
  let jaw = jawLine(size.width);
  let earZone = soften(maskMath(Math.max, polygonMask(size, EAR.shape), ellipseMask(size, EAR.hoop)), 14, 16);

  // The face base: shaved scalp under the hair, ear side without the ear, eyes closed, no brows, no nose.
  // Under her front hair the head shows more hair (the edit of her hair from behind), not the shaved scalp: a lock that
  // swings uncovers hair behind it, never a bald patch; only the forehead runs on as skin, toned to the master's.
  let skin = soften(regionMask(size, (x, y) => {
    let i = (y * size.width + x) * 4;
    let [r, g, b] = edits.hairless.data.subarray(i, i + 3);
    return r > 125 && g > 80 && r - b > 30 && r < 236;
  }), -2, 6);
  let forehead = maskMath((s, f) => s * f, soften(skin, -8, 20), soften(polygonMask(size, FOREHEAD), -10, 40));
  // Toned twice: over a wide reach for the forehead's light, then closely for the hairline's shade around the seam.
  let bare = maskMath((s, h) => s * (1 - h), skin, soften(hair, 8, 0));
  let toned = matchTone(matchTone(edits.hairless, plain, bare, 48), plain, bare, 10);
  let face = blendIn(edits['hair-back'], toned, maskMath((h, f) => Math.max(1 - h, f), soften(hair, -6, 12), forehead));
  face = blendIn(face, plain, maskMath((h) => 1 - h, soften(hair, 0, 10)));
  face = blendIn(face, edits['ear-off'], earZone);
  for (let side of ['r', 'l']) face = blendIn(face, edits['face-bare'], soften(polygonMask(size, BROWS[side].shape), 24, 14));
  face = blendIn(face, edits['face-bare'], soften(polygonMask(size, NOSE), 10, 24));
  // Closed lids only where the opening and the lash line move over them in a blink: around it the master stays.
  for (let side of ['r', 'l']) {
    let { opening, wing } = EYES[side];
    face = blendIn(face, edits['eyes-closed'], soften(lidReach(size, opening, wing), -6, 6));
  }
  let silhouette = soften(regionMask(size, (x, y) => {
    let i = (y * size.width + x) * 4;
    return Math.min(edits.hairless.data[i], edits.hairless.data[i + 1], edits.hairless.data[i + 2]) < 236;
  }), 0, 0);
  // Closed over the implant's highlights, as light as the studio.
  silhouette = soften(soften(silhouette, 6, 0), -7, 3);
  let faceMask = maskMath((a, b, c) => a * b * (1 - c), soften(polygonMask(size, FACE), 0, 6), silhouette, soften(belowLine(size, jaw, 1), 0, 3));

  // Eyes: the right one from the master, the left one from under the visor; the white under the iris from the edit
  // without irises, the iris under the lids from the edit with the whole iris.
  let eyes = {
    whites: blank(size),
    irises: blank(size),
    glints: blank(size),
    rim: blank(size),
    lids: blank(size),
  };
  for (let [side, source] of [['r', master], ['l', plain]]) {
    let { opening, iris, wing, band } = EYES[side];
    let parts = eyeFromEdits(source, {
      bare: edits[`eyes-no-iris-${side}`],
      full: edits['irises-full'],
      opening,
      iris,
      cover: eyeCover(size, side),
      // Her catchlights are broad window reflections, dimmer than a point light's.
      glint: 135,
    });
    let open = polygonMask(size, opening);
    let rim = maskMath((reach, o) => reach * (1 - o), soften(lidReach(size, opening, wing), 0, 8), soften(open, -1, 2));
    let region = soften(open, 30, 0);
    eyes.whites = blendIn(eyes.whites, parts.whites, region);
    eyes.irises = blendIn(eyes.irises, parts.iris, region);
    eyes.glints = blendIn(eyes.glints, parts.glints, region);
    eyes.rim = blendIn(eyes.rim, cutLayer(source, rim), region);
    eyes.lids = blendIn(eyes.lids, cutLayer(edits['eyes-closed'], soften(ellipseMask(size, band), -4, 16)), soften(ellipseMask(size, band), 2, 0));
  }

  let brows = Object.fromEntries(['r', 'l'].map((side) => [
    side,
    cutLayer(side === 'r' ? master : plain, soften(polygonMask(size, BROWS[side].shape), 14, 8)),
  ]));
  let nose = cutLayer(plain, soften(polygonMask(size, NOSE), 0, 28));

  // Mouths: each frame's patch blends into the cheeks above and ends at its own jaw line below.
  let patch = soften(polygonMask(size, MOUTH.patch), 0, 40);
  let mouth = (image, drop = 0) => cutLayer(image, maskMath((a, b) => a * (1 - b), patch, soften(belowLine(size, jawLine(size.width, drop), 1), 0, 2)));
  let mouths = {
    default: mouth(plain),
    slight: mouth(edits['mouth-slight']),
    a: mouth(edits['mouth-a'], MOUTH.drop.a),
    ee: mouth(edits['mouth-ee']),
    oh: mouth(edits['mouth-oh'], MOUTH.drop.oh),
    smile: cutLayer(edits['mouth-smile'], soften(polygonMask(size, MOUTH.smile), 0, 40)),
  };

  let ear = cutLayer(master, soften(polygonMask(size, EAR.shape), 1, 3));
  let ring = maskMath((h, e) => h * (1 - e), soften(ellipseMask(size, EAR.hoop), 6, 4), polygonMask(size, EAR.shape));
  let hoop = unmixLayer(master, edits['ear-off'], ring, { floor: 14 });

  // The visor: its frame, mount and glow un-mixed from the face without it; its glass a smooth tint (un-mixed too, the
  // glass would carry the eye behind it, which the edit redrew a little apart).
  let outline = polygonMask(size, VISOR);
  let frame = unmixLayer(master, plain, maskMath((grown, inner, mount) => Math.max(grown * (1 - inner), mount), soften(outline, 12, 8), soften(outline, -12, 8), soften(polygonMask(size, VISOR_MOUNT), 4, 4)), { floor: 8 });
  let glass = cutLayer(blurLayer(unmixLayer(master, plain, soften(outline, -6, 6), { floor: 3 }), 12), soften(outline, -4, 4));
  let visor = blendIn(glass, frame, alphaMask(frame, 1));

  return {
    plain,
    jaw,
    face: cutLayer(face, faceMask),
    faceMask,
    eyes,
    brows,
    nose,
    mouths,
    ear,
    hoop,
    visor,
  };
}

