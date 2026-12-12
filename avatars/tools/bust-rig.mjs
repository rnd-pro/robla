// The rig of a single-master bust (a photoreal human, see skills/robla/photoreal-human.md): the standard upright rig
// (biped.mjs) with the roles a single master keeps inside its head image left out. Eyes and brows are not separate
// layers: a blink draws the closed-eye edit over the eyes only, so a blink during speech keeps the speaking mouth, and
// each mood shows its own face: an upper-face layer (brows, eyes) that fades in with the mood and stays while the
// mouth speaks, and a closed mood mouth while it is silent. A mood may close its own eyes (its brows and lids differ
// from the neutral ones); its lids then replace the neutral lids while it shows. Arms the bust shows belong to the
// torso image.
//
// Images, all canvas-sized and on the master's grid (bust.mjs cuts them): torso; head { default, slight, a, ee, oh },
// whole heads that differ only in the mouth; lids, the closed eyes alone (an edit layer); moods { happy, hint, wrong },
// each { face, mouth, lids? }: face the mood's upper face alone (an edit layer), mouth a whole head with the mood's
// closed mouth, lids the mood's closed eyes alone. Anchors as for `bipedRig`; the arms' anchors may be left out (their bones then sit below the canvas).
// `hair` { near: [x, y, r0, r1] }: long hair that hangs past the jaw bends from the head to the body: the head images
// follow the head within r0 canvas units of the point and the body beyond r1.

import { bipedRig, combinations } from './biped.mjs';

/**
 * The mood faces: the input each one follows, and whether it shows at a value of that input. A face switches where its
 * closed mood mouth does and never fades: two photos half blended show doubled brows while the engine eases a mood.
 */
const MOOD_FACES = {
  happy: {
    input: 'eyes.smile',
    role: 'head.smile',
    shown: (v) => v >= 0.5,
  },
  hint: {
    input: 'brows.angle',
    role: 'head.flat',
    shown: (v) => v >= 0.3,
  },
  wrong: {
    input: 'brows.angle',
    role: 'head.frown',
    shown: (v) => v <= -0.5,
  },
};
/** Without brows a mood's brow angle only picks its face: the hint face is whole at 1, not at the engine's 0.4. */
const BUST_MOODS = {
  hint: {
    'brows.angle': 1,
  },
};

const onCanvas = (image) => ({
  ...image,
  placement: {
    origin: [0, 0],
    scale: 1,
  },
});
const isEmpty = (image) => {
  for (let i = 3; i < image.data.length; i += 4) if (image.data[i]) return false;
  return true;
};

/**
 * @param {Object} options
 * @param {string} options.id
 * @param {string} options.name
 * @param {{ width: number, height: number }} options.canvas
 * @param {any} options.anchors `bipedRig` anchors; `mouthCorner` is ignored (the mouths are drawn whole)
 * @param {any} options.torso
 * @param {{ default: any, slight: any, a: any, ee: any, oh: any }} options.head
 * @param {any} options.lids
 * @param {Partial<Record<'happy' | 'hint' | 'wrong', { face: any, mouth: any, lids?: any }>>} [options.moods]
 * @param {'independent' | 'jaw' | 'anatomical'} [options.mouthMechanics] a realistic human is `anatomical`
 * @param {{ near: number[] }} [options.hair]
 */
export function bustRig({ id, name, canvas, anchors, torso, head, lids, moods = {}, mouthMechanics = 'anatomical', hair }) {
  let blank = {
    ...canvas,
    data: new Uint8Array(canvas.width * canvas.height * 4),
  };
  let below = (x) => ({
    shoulder: [x, canvas.height + 40],
    elbow: [x, canvas.height + 200],
    hand: [x, canvas.height + 360],
  });
  let moodParts = Object.fromEntries(Object.entries(moods).map(([mood, { mouth }]) => [MOOD_FACES[mood].role, onCanvas(mouth)]));
  let { rig, skin } = bipedRig({
    id,
    name,
    canvas,
    anchors: {
      'arm.r': below(canvas.width * 0.2),
      'arm.l': below(canvas.width * 0.8),
      ...anchors,
      mouthCorner: null,
    },
    parts: {
      torso: onCanvas(torso),
      head: {
        default: onCanvas(head.default),
        slight: onCanvas(head.slight),
        a: onCanvas(head.a),
      },
      'head.ee': onCanvas(head.ee),
      'head.oh': onCanvas(head.oh),
      ...moodParts,
      'eye.whites': blank,
      'eye.irises': blank,
      'eye.lids': onCanvas(lids),
      'arm.r': blank,
      'arm.l': blank,
    },
    mouthMechanics,
  });

  // The roles the bust keeps inside its images draw nothing: their layers go, their bones stay.
  let empty = new Set(rig.layers.filter((layer) => Object.values(skin[layer.id]).every((image) => !image || isEmpty(image))).map((layer) => layer.id));
  rig.layers = rig.layers.filter((layer) => !empty.has(layer.id));
  for (let layerId of empty) delete skin[layerId];

  // Everything drawn on the face deforms exactly as the head does.
  let { parent, bind } = rig.layers.find((layer) => layer.id === 'art.head');
  let onHead = {
    parent,
    ...(bind && { bind }),
  };
  Object.assign(rig.layers.find((layer) => layer.id === 'art.eye.lids'), onHead);
  let keysOf = (input) => rig.parameters.find((parameter) => parameter.id === input).keys;
  let faces = Object.entries(moods).map(([mood, { face }]) => {
    let { input, shown } = MOOD_FACES[mood];
    skin[`art.face.${mood}`] = {
      default: onCanvas(face),
    };
    return {
      id: `art.face.${mood}`,
      ...onHead,
      frames: {
        default: null,
      },
      opacity: {
        axes: [input],
        keyforms: keysOf(input).map((value) => [shown(value) ? 1 : 0]),
      },
    };
  });
  // The mood faces lie over every mouth frame and under the closed eyes, so a blink still closes a mood's eyes.
  let lidsAt = rig.layers.findIndex((layer) => layer.id === 'art.eye.lids');
  rig.layers.splice(lidsAt, 0, ...faces);
  let ownLids = Object.entries(moods).filter(([, mood]) => mood.lids);
  if (ownLids.length) {
    let lidsLayer = rig.layers.find((layer) => layer.id === 'art.eye.lids');
    let closedAt = new Map(keysOf('eyes.open').map((key, n) => [key, lidsLayer.opacity.keyforms[n][0]]));
    let moodShown = (mood, v) => (MOOD_FACES[mood].shown(v[MOOD_FACES[mood].input]) ? 1 : 0);
    let opacity = (moodIds, weight) => {
      let axes = [
        'eyes.open',
        ...new Set(moodIds.map((mood) => MOOD_FACES[mood].input)),
      ];
      return {
        axes,
        keyforms: combinations(axes, keysOf).map((v) => [closedAt.get(v['eyes.open']) * weight(v)]),
      };
    };
    let moodIds = ownLids.map(([mood]) => mood);
    lidsLayer.opacity = opacity(moodIds, (v) => 1 - Math.max(...moodIds.map((mood) => moodShown(mood, v))));
    let moodLidLayers = ownLids.map(([mood, { lids: image }]) => {
      skin[`art.eye.lids.${mood}`] = {
        default: onCanvas(image),
      };
      return {
        id: `art.eye.lids.${mood}`,
        ...onHead,
        frames: {
          default: null,
        },
        opacity: opacity([mood], (v) => moodShown(mood, v)),
      };
    });
    rig.layers.splice(rig.layers.indexOf(lidsLayer) + 1, 0, ...moodLidLayers);
  }
  if (hair) {
    let heads = new Set(['art.head', 'art.head.ee', 'art.head.oh', ...Object.values(MOOD_FACES).map(({ role }) => `art.${role}`)]);
    for (let layer of rig.layers.filter(({ id: layerId }) => heads.has(layerId))) {
      layer.bind = [[parent, { near: hair.near }], ['torso', 'rest']];
    }
  }
  rig.layers.forEach((layer, order) => {
    layer.order = order;
  });
  if (moods.hint) rig.moods = BUST_MOODS;
  return {
    rig,
    skin,
  };
}
