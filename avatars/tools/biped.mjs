// The standard rig of an upright character: a character gives its layer images by role and a few anchor points, and
// gets a rig that declares every input of the engine: a head turn split into depths, a face (blink, gaze with a
// steadier eye glint, squint, brows, mouth positions and corners), a breathing and turning body, two arms and a
// swinging tail.
//
// Roles (all required unless marked): torso (neck included), arm.r, arm.l (the torso's palette; an arm in front of
// the torso has no outline at its shoulder end), head (frames default, slight, a), head.ee, head.oh (all of one palette),
// head.flat, head.frown (optional, for a character without brows: the closed mouth of a doubtful and of a worried
// mood, shown by the brows' angle that a brow would take, so the mood keeps its face), head.smile (optional, the same
// for a happy mood: the closed smile shown while `eyes.smile` is at least 0.5),
// eye.whites, eye.irises (no glint), eye.glints (optional), eye.rim (optional: the lid line of the open eye, drawn
// over iris and glint), eye.lids (closed), brow.r, brow.l (optional together: the rig follows the master, so a
// character without brows has none and its rig lists them as `absent`), tail (optional),
// torso.front (optional: the part of the body in front of the near arms and behind the head, as a scarf or a collar),
// eyewear (optional) with eyewear.far (the far temple, drawn behind the head), eyewear.lens (the lens shapes) and
// eyewear.shine (reflections reaching past the lenses),
// snout (optional: the part of the head that stands in front of the eyewear),
// dial.needle (optional: the needle of a gauge on the body, with its hub, drawn over the torso that shows the dial
// without it).
// "r" is the character's right: the left side of the screen.
//
// Anchors, canvas units: head { center, half, muzzle: [x, y, radius], pivot, crown (optional) }, mouthCorner (or null),
// eyes { top, shut },
// brow.r / brow.l { rect, inner: 'right' | 'left' } with brows, torso { center, half, chest, waist, feet }, arm.r / arm.l
// { shoulder, elbow, hand, behind (optional: drawn behind the torso) }, tail { root, middle, tip, end } with a tail,
// dial { pivot, sweep } with a needle.
//
// The needle turns about `dial.pivot` (its hub's centre) by `dial.sweep` degrees (clockwise on screen) as its own input
// `dial.needle` goes from 0 (as drawn) to 1. Nothing in the engine moves it: a custom gesture of the avatar does.
//
// `head.crown` [x, y] is where a part standing on the head (an antenna, a hat's peak) meets it: the head layers above
// it move rigidly with the head at that point, since the head turn reaches only a little past the head's own circle.
//
// `master` (optional, the master image on the canvas): the rig follows it. Where an arm and the torso overlap, the
// master shows which one is in front; that decides `behind`, and a `behind` that says otherwise is refused.
//
// `mouthMechanics` (optional) is written into the rig as given. This rig draws its mouths as head frames, as a
// stylized (`independent`) mouth does; for `jaw` or `anatomical` the frames are left to a person's review.

/** The head turn by depth, canvas units on a 1024 wide canvas at a full turn: shift of the whole layer, extra shift
 * of its middle, extra shift at the muzzle. */
const DEPTHS = {
  head: [6, 14, 14],
  eyes: [13, 14, 6],
  irises: [16, 14, 6],
  brows: [19, 14, 4],
  eyewear: [27, 14, 8],
};
/** How far a reflection slides over a lens, canvas units: against a turn of the head or body, and with a nod. */
const SHINE = { head: -34, body: -14, nod: 18 };

const parameter = (id, min, max, rest, keys) => ({ id, min, max, default: rest, ...(keys && { keys }) });
const signed = (id, rest = 0) => parameter(id, -1, 1, rest, [-1, 0, 1]);
const unit = (id, rest = 0, keys) => parameter(id, 0, 1, rest, keys);
const round = (value) => Math.round(value * 100) / 100;
const smooth = (from, to, v) => {
  let t = Math.min(1, Math.max(0, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
const bell = (x, y, [cx, cy], radius) => Math.exp(-(((x - cx) ** 2 + (y - cy) ** 2) / radius ** 2));

/** Pixels where both layers are solid, under this count, say nothing about which one is in front. */
const MIN_OVERLAP = 200;

/**
 * Which of two canvas-sized layers the master shows in front where both are solid: `a`, `b`, or null when they barely
 * overlap. Each overlapping pixel votes for the layer whose colour is nearer the master's there.
 * @param {{ data: Uint8Array }} master
 * @param {{ data: Uint8Array }} a
 * @param {{ data: Uint8Array }} b
 * @returns {'a' | 'b' | null}
 */
export function frontOnMaster(master, a, b) {
  let votes = 0;
  let overlap = 0;
  let distance = (layer, i) => Math.hypot(layer.data[i] - master.data[i], layer.data[i + 1] - master.data[i + 1], layer.data[i + 2] - master.data[i + 2]);
  for (let i = 0; i < master.data.length; i += 4) {
    if (a.data[i + 3] < 240 || b.data[i + 3] < 240 || master.data[i + 3] < 240) continue;
    let da = distance(a, i);
    let db = distance(b, i);
    if (Math.abs(da - db) < 24) continue;
    overlap += 1;
    votes += da < db ? 1 : -1;
  }
  if (overlap < MIN_OVERLAP) return null;
  return votes > 0 ? 'a' : 'b';
}

/** Every combination of the axes' keys, the first axis changing slowest, as the format stores keyforms. */
export const combinations = (axes, keysOf) => axes.reduce(
  (all, id) => all.flatMap((values) => keysOf(id).map((key) => ({ ...values, [id]: key }))),
  [{}],
);

export function bipedRig({ id, name, canvas, anchors, parts, master = null, mouthMechanics }) {
  let { head, mouthCorner, eyes, torso } = anchors;
  let unitX = canvas.width / 1024;
  let hasBrows = Boolean(parts['brow.r'] || parts['brow.l']);
  if (hasBrows && !(parts['brow.r'] && parts['brow.l'])) throw new Error(`${id}: brows need both brow.r and brow.l`);
  let behind = Object.fromEntries(['r', 'l'].map((side) => {
    let declared = anchors[`arm.${side}`].behind;
    let front = master ? frontOnMaster(master, parts.torso, parts[`arm.${side}`]) : null;
    if (front && declared !== undefined && declared !== (front === 'a')) {
      throw new Error(`${id}: arm.${side} is drawn ${declared ? 'behind' : 'in front of'} the torso, the master shows it ${front === 'a' ? 'behind' : 'in front'}`);
    }
    return [side, front ? front === 'a' : Boolean(declared)];
  }));
  let closedMoodMouths = Boolean(parts['head.flat'] || parts['head.frown'] || parts['head.smile']);
  if (closedMoodMouths && hasBrows) throw new Error(`${id}: head.flat, head.frown and head.smile stand in for brows; a character with brows shows its moods with them`);
  let parameters = [
    unit('breath'),
    // Open and closed eyes swap in one narrow step: a cross-fade would show both, half transparent.
    unit('eyes.open', 1, [0, 0.199, 0.2, 0.35, 1]),
    unit('eyes.smile', 0, parts['head.smile'] ? [0, 0.499, 0.5, 1] : undefined),
    unit('mouth.open', 0, [0, 0.149, 0.15, 1]),
    parameter('mouth.form', -1, 1, 0.2, [-1, -0.3, -0.299, 0, 0.499, 0.5, 1]),
    ...(hasBrows ? [signed('brows.y'), signed('brows.angle')] : []),
    // Without brows, the brows' angle of a mood picks its closed mouth: worried (-1..-0.5) frowns, doubtful (0.3..1) is flat.
    ...(!hasBrows && (parts['head.flat'] || parts['head.frown']) ? [parameter('brows.angle', -1, 1, 0, [-1, -0.5, -0.499, 0.299, 0.3, 1])] : []),
    signed('head.yaw'),
    signed('head.pitch'),
    signed('head.roll'),
    signed('body.yaw'),
    signed('gaze.x'),
    signed('gaze.y'),
    unit('arm.r'),
    signed('arm.r.wave'),
    signed('arm.l.wave'),
    signed('arm.r.swing'),
    signed('arm.l.swing'),
    ...(parts.tail ? [0, 1, 2].map((n) => signed(`tail.sway${n}`)) : []),
    ...(parts['dial.needle'] ? [unit('dial.needle')] : []),
  ];
  let keysOf = (param) => {
    let found = parameters.find((p) => p.id === param);
    return found.keys ?? [found.min, found.max];
  };
  let bone = (node, parent, pivot, axes, pose) => ({
    id: node,
    type: 'bone',
    ...(parent && { parent }),
    pivot,
    axes,
    keyforms: combinations(axes, keysOf).map((values) => {
      let { angle = 0, x = 0, y = 0, scaleX = 1, scaleY = 1 } = pose(values);
      return [angle, x, y, scaleX, scaleY].map(round);
    }),
  });
  let warp = (node, parent, rect, cols, rows, axes, offset) => ({
    id: node,
    type: 'warp',
    ...(parent && { parent }),
    rect,
    grid: { cols, rows },
    axes,
    keyforms: combinations(axes, keysOf).map((values) => {
      let points = [];
      for (let r = 0; r <= rows; r += 1) {
        for (let c = 0; c <= cols; c += 1) {
          points.push(...offset(rect[0] + (rect[2] * c) / cols, rect[1] + (rect[3] * r) / rows, values).map(round));
        }
      }
      return points;
    }),
  });

  let margin = 120 * unitX;
  let whole = [-margin, -margin, canvas.width + 2 * margin, canvas.height + 2 * margin];
  // The body turns and breathes above the feet, which stay planted.
  let body = warp('torso', null, whole, 8, 14, ['body.yaw', 'breath', 'head.yaw'], (x, y, v) => {
    let planted = 1 - smooth(torso.waist, torso.feet, y);
    let middle = Math.max(0, 1 - ((x - torso.center) / torso.half) ** 2);
    let turn = v['body.yaw'] + 0.3 * v['head.yaw'];
    return [
      unitX * turn * planted * (9 + 13 * middle),
      -unitX * 9 * v.breath * (1 - smooth(torso.chest, torso.waist, y)),
    ];
  });
  let neck = bone('neck', 'torso', head.pivot, ['head.yaw', 'head.roll'], (v) => ({
    angle: 7 * v['head.roll'],
    x: 7 * unitX * v['head.yaw'],
  }));

  let headRect = [head.center[0] - head.half * 1.35, head.center[1] - head.half * 1.35, head.half * 2.7, head.half * 2.7];
  let turnOffset = (depth) => {
    let [slide, curve, muzzle] = DEPTHS[depth];
    return (x, y, v) => {
      let u = (x - head.center[0]) / head.half;
      let w = (y - head.center[1]) / head.half;
      let front = muzzle * bell(x, y, head.muzzle, head.muzzle[2]);
      return [
        unitX * v['head.yaw'] * (slide + curve * Math.max(0, 1 - 0.8 * u * u) + front),
        -unitX * v['head.pitch'] * 0.65 * (slide + curve * Math.max(0, 1 - 0.8 * w * w) + front),
      ];
    };
  };
  let turn = (depth) => warp(`turn.${depth}`, 'neck', headRect, 6, 6, ['head.yaw', 'head.pitch'], turnOffset(depth));
  let crown = head.crown ? bone('head.crown', 'neck', head.crown, ['head.yaw', 'head.pitch'], (v) => {
    let [x, y] = turnOffset('head')(...head.crown, v);
    return {
      x,
      y,
    };
  }) : null;
  // A `null` mouth corner keeps drawn mouth pieces (paper, flat cartoon) unwarped: their shapes are the vowels.
  let corner = warp('mouth.corner', 'turn.head', headRect, 14, 14, ['mouth.form'], (x, y, v) => {
    let pull = mouthCorner ? (v['mouth.form'] - 0.2) * bell(x, y, mouthCorner, 75 * unitX) : 0;
    return [-9 * unitX * pull, -28 * unitX * pull];
  });
  let jaw = anchors.jawLift ? warp('mouth.jaw', 'mouth.corner', headRect, 10, 10, ['mouth.open'], (x, y, v) => {
    let jawCentre = [head.muzzle[0], head.muzzle[1] + 50 * unitX];
    let pull = v['mouth.open'] * bell(x, y, jawCentre, 110 * unitX);
    return [0, unitX * anchors.jawLift * pull];
  }) : null;

  let brows = !hasBrows ? [] : ['r', 'l'].map((side) => {
    let { rect, inner } = anchors[`brow.${side}`];
    let axes = eyes.gazeLift > 0 ? ['brows.y', 'brows.angle', 'gaze.y'] : ['brows.y', 'brows.angle'];
    return warp(`brow.${side}`, 'turn.brows', rect, 2, 1, axes, (x, y, v) => {
      let along = Math.min(1, Math.max(0, (x - rect[0]) / rect[2]));
      let near = inner === 'right' ? along : 1 - along;
      let gazeFollow = eyes.gazeLift > 0 ? 0.4 * eyes.gazeLift * Math.min(0, v['gaze.y']) : 0;
      return [0, unitX * (-22 * v['brows.y'] + v['brows.angle'] * (24 * near - 8) + gazeFollow)];
    });
  });

  let eyeCentre = head.center[0];
  let gazeLiftNode = eyes.gazeLift > 0 ? warp(
    'eyes.gazeLift',
    'turn.eyes',
    [head.center[0] - head.half * 0.9, eyes.top - 70 * unitX, head.half * 1.8, (eyes.shut - eyes.top) + 120 * unitX],
    2,
    2,
    ['gaze.y'],
    (_x, y, v) => {
      let topFactor = 1 - smooth(eyes.top + 38 * unitX, eyes.shut + 22 * unitX, y);
      let lift = v['gaze.y'] < 0 ? eyes.gazeLift * v['gaze.y'] : 0.35 * eyes.gazeLift * v['gaze.y'];
      return [0, unitX * lift * topFactor];
    },
  ) : null;
  let eyewearNode = () => {
    let [slide, curve] = DEPTHS.eyewear;
    if (anchors.eyewear?.rigid) {
      return bone('turn.eyewear', 'neck', head.center, ['head.yaw', 'head.pitch'], (v) => ({
        x: unitX * (slide + curve) * v['head.yaw'],
        y: -unitX * 0.65 * (slide + curve) * v['head.pitch'],
      }));
    }
    return turn('eyewear');
  };

  let face = [
    turn('head'), ...(crown ? [crown] : []), corner, ...(jaw ? [jaw] : []),
    turn('eyes'),
    ...(gazeLiftNode ? [gazeLiftNode] : []),
    bone('eyes.smile', gazeLiftNode ? 'eyes.gazeLift' : 'turn.eyes', [eyeCentre, eyes.top], ['eyes.smile'], (v) => ({ scaleY: 1 - 0.3 * v['eyes.smile'] })),
    // The lids' opening: it closes to the shut line and is nearly shut when the closed lids take over (eyes.open 0.2).
    bone('eyes.blink', 'eyes.smile', [eyeCentre, eyes.shut], ['eyes.open'], (v) => ({
      scaleY: v['eyes.open'] <= 0.2 ? 0.06 : 0.06 + 0.94 * ((v['eyes.open'] - 0.2) / 0.8),
    })),
    turn('irises'),
    bone('gaze', 'turn.irises', [eyeCentre, eyes.top], ['gaze.x', 'gaze.y'], (v) => ({
      x: 11 * unitX * v['gaze.x'],
      y: 8 * unitX * v['gaze.y'],
    })),
    bone('glint', 'turn.irises', [eyeCentre, eyes.top], ['gaze.x', 'gaze.y'], (v) => ({
      x: 3 * unitX * v['gaze.x'],
      y: 2 * unitX * v['gaze.y'],
    })),
    ...(hasBrows ? [turn('brows'), ...brows] : []),
    ...(parts.eyewear ? [eyewearNode()] : []),
    ...(parts['eyewear.shine'] ? [bone('shine', 'turn.eyewear', head.center, ['head.yaw', 'head.pitch', 'body.yaw'], (v) => ({
      x: unitX * (SHINE.head * v['head.yaw'] + SHINE.body * v['body.yaw']),
      y: unitX * SHINE.nod * v['head.pitch'],
    }))] : []),
  ];

  let arms = ['r', 'l'].flatMap((side) => {
    let cfg = anchors[`arm.${side}`];
    let { shoulder, elbow, wrist } = cfg;
    // Positive opens the arm out to its own side: clockwise on screen for the character's right arm.
    let out = side === 'r' ? 1 : -1;
    let raised = side === 'r';
    let raiseAngle = cfg.raiseAngle ?? out * 34;
    let forearmRaiseAngle = cfg.forearmRaiseAngle ?? 0;
    let handRaiseAngle = cfg.handRaiseAngle ?? 0;
    let raiseY = cfg.raiseY ?? 0;
    let waveAngle = cfg.waveAngle ?? out * 9;
    let forearmWaveAngle = cfg.forearmWaveAngle ?? out * 15;
    let handWaveAngle = cfg.handWaveAngle ?? out * 8;
    let waveY = cfg.waveY ?? 0;
    let inwardScale = cfg.inwardScale ?? 0.35;
    // An arm comes in only a little before it covers the belly or disappears behind it.
    let wave = (v) => v[`arm.${side}.wave`] * (v[`arm.${side}.wave`] < 0 ? inwardScale : 1);
    let forearmAxes = raised && forearmRaiseAngle
      ? ['arm.r', `arm.${side}.wave`, `arm.${side}.swing`]
      : [`arm.${side}.wave`, `arm.${side}.swing`];
    let handAxes = raised && handRaiseAngle
      ? ['arm.r', `arm.${side}.wave`, `arm.${side}.swing`]
      : [`arm.${side}.wave`, `arm.${side}.swing`];
    return [
      bone(`arm.${side}`, 'torso', shoulder, raised ? ['arm.r', 'arm.r.wave'] : ['arm.l.wave'], (v) => ({
        angle: raiseAngle * (raised ? v['arm.r'] : 0) + waveAngle * wave(v),
        y: unitX * (raiseY * (raised ? v['arm.r'] : 0) + waveY * wave(v)),
      })),
      bone(`forearm.${side}`, `arm.${side}`, elbow, forearmAxes, (v) => ({
        angle: (raised && forearmRaiseAngle ? forearmRaiseAngle * v['arm.r'] : 0) + forearmWaveAngle * wave(v) + 7 * v[`arm.${side}.swing`],
      })),
      ...(wrist ? [
        bone(`hand.${side}`, `forearm.${side}`, wrist, handAxes, (v) => ({
          angle: (raised && handRaiseAngle ? handRaiseAngle * v['arm.r'] : 0) + handWaveAngle * wave(v) + 5 * v[`arm.${side}.swing`],
        })),
      ] : []),
    ];
  });

  let tail = parts.tail ? [
    bone('tail0', 'torso', anchors.tail.root, ['tail.sway0', 'breath'], (v) => ({ angle: 4 * v['tail.sway0'] + 1.5 * v.breath })),
    bone('tail1', 'tail0', anchors.tail.middle, ['tail.sway1'], (v) => ({ angle: 7 * v['tail.sway1'] })),
    bone('tail2', 'tail1', anchors.tail.tip, ['tail.sway2'], (v) => ({ angle: 9 * v['tail.sway2'] })),
  ] : [];

  let dial = parts['dial.needle'] ? [
    bone('dial.needle', 'torso', anchors.dial.pivot, ['dial.needle'], (v) => ({ angle: anchors.dial.sweep * v['dial.needle'] })),
  ] : [];

  let chain = (key, inputs, settings, outputs) => ({
    id: key,
    inputs: inputs.map(([param, type, weight]) => ({ parameter: param, type, weight })),
    chain: settings,
    outputs: outputs.map((param, segment) => ({ parameter: param, type: 'angle', segment, scale: 0.05 })),
  });
  let sway = [['body.yaw', 'x', 55], ['head.yaw', 'x', 18], ['breath', 'y', -10]];
  let physics = [
    ...['r', 'l'].map((side) => chain(`arm.${side}`, sway, { segments: 1, length: 90, stiffness: 18, damping: 0.14 }, [`arm.${side}.swing`])),
    ...(parts.tail ? [chain('tail', sway, { segments: 3, length: 85, stiffness: 10, damping: 0.07, wind: 28 }, ['tail.sway0', 'tail.sway1', 'tail.sway2'])] : []),
  ];

  let shift = (key, axes, offset) => ({
    id: key,
    axes,
    keyforms: combinations(axes, keysOf).map((v) => offset(v).map((value) => round(value * unitX))),
  });
  let parallax = [
    shift('skin.body', ['body.yaw', 'breath'], (v) => [6 * v['body.yaw'], -4 * v.breath]),
    ...['r', 'l'].map((side) => shift(`skin.arm.${side}`, [`arm.${side}.wave`, `arm.${side}.swing`], (v) => [
      (side === 'r' ? -4 : 4) * v[`arm.${side}.wave`] + 4 * v[`arm.${side}.swing`], 0,
    ])),
    ...(parts.tail ? [shift('skin.tail', ['tail.sway1', 'body.yaw'], (v) => [7 * v['tail.sway1'], 4 * v['body.yaw']])] : []),
  ];

  let eyeShown = { axes: ['eyes.open'], keyforms: [[0], [0], [1], [1], [1]] };
  // A drawn vowel mouth replaces the open one while the vowel shapes it, and a closed mood mouth the closed one while
  // the mood pulls the corners down: stepped, and the head below it is hidden, so two mouths never mix.
  let shapeOf = (v) => {
    if (v['mouth.open'] >= 0.15) return v['mouth.form'] >= 0.5 ? 'ee' : v['mouth.form'] <= -0.3 ? 'oh' : 'open';
    if (parts['head.frown'] && v['brows.angle'] <= -0.5) return 'frown';
    if (parts['head.flat'] && v['brows.angle'] >= 0.3) return 'flat';
    if (parts['head.smile'] && v['eyes.smile'] >= 0.5) return 'smile';
    return 'open';
  };
  let mouthAxes = [
    'mouth.open',
    'mouth.form',
    ...(parts['head.flat'] || parts['head.frown'] ? ['brows.angle'] : []),
    ...(parts['head.smile'] ? ['eyes.smile'] : []),
  ];
  let mouth = (shown) => ({
    axes: mouthAxes,
    keyforms: combinations(mouthAxes, keysOf).map((v) => [shown(shapeOf(v)) ? 1 : 0]),
  });
  // The shoulder turns rigidly about the middle of its round end; only the hand's end bends at the elbow.
  let skinned = (side) => {
    let { hand, wrist, elbow, shoulder } = anchors[`arm.${side}`];
    if (wrist) {
      // Parametric joint planes: everything past the wrist (palm, fingers, held props) is 100% rigid `hand`,
      // between elbow and wrist is `forearm`, and before the elbow is `arm` (upper arm).
      let fdx = wrist[0] - elbow[0], fdy = wrist[1] - elbow[1];
      let hdx = hand[0] - wrist[0], hdy = hand[1] - wrist[1];
      let sdx = elbow[0] - shoulder[0], sdy = elbow[1] - shoulder[1];
      // Elbow plane bisects upper-arm and forearm directions so vertices past the elbow bend smoothly.
      let eLen1 = Math.hypot(sdx, sdy) || 1, eLen2 = Math.hypot(fdx, fdy) || 1;
      let edx = sdx / eLen1 + fdx / eLen2, edy = sdy / eLen1 + fdy / eLen2;
      return {
        parent: `arm.${side}`,
        bind: [
          [`hand.${side}`, { past: [wrist[0], wrist[1], hdx || fdx, hdy || fdy, 36 * unitX] }],
          [`forearm.${side}`, { past: [elbow[0], elbow[1], edx || fdx, edy || fdy, 48 * unitX] }],
          [`arm.${side}`, 'rest'],
        ],
        parallax: { id: `skin.arm.${side}`, root: [0.15, 0.6, 0] },
      };
    }
    return {
      parent: `arm.${side}`,
      bind: [
        [`forearm.${side}`, { near: [...hand, 110 * unitX, 235 * unitX] }],
        [`arm.${side}`, 'rest'],
      ],
      parallax: { id: `skin.arm.${side}`, root: [0.15, 0.6, 0] },
    };
  };
  // No inner parallax on the head base: its lines are mostly its outline, which parallax would double.
  let headParent = jaw ? 'mouth.jaw' : 'mouth.corner';
  let headLayer = crown
    ? {
      parent: headParent,
      bind: [
        ['head.crown', { past: [...head.crown, 0, -1, 24 * unitX] }],
        [headParent, 'rest'],
      ],
    }
    : { parent: headParent };
  // An arm in front of the torso joins it without a line; one behind it is separated by the torso's own outline.
  let [farArms, nearArms] = [true, false].map((far) => ['r', 'l']
    .filter((side) => behind[side] === far)
    .map((side) => ({ id: `arm.${side}`, ...skinned(side) })));
  let torsoSkin = {
    parent: 'torso',
    bind: [['neck', { near: [...head.pivot, 50 * unitX, 190 * unitX] }], ['torso', 'rest']],
    parallax: { id: 'skin.body', root: [0, 1, 0.3] },
  };
  let layers = [
    parts.tail && {
      id: 'tail',
      parent: 'tail0',
      bind: [
        ['tail2', { near: [...anchors.tail.end, 90 * unitX, 300 * unitX] }],
        ['tail1', { near: [...anchors.tail.tip, 80 * unitX, 330 * unitX] }],
        ['tail0', 'rest'],
      ],
      parallax: { id: 'skin.tail', root: [0, 1, 0.3] },
    },
    ...farArms,
    {
      id: 'torso',
      ...torsoSkin,
    },
    parts['dial.needle'] && { id: 'dial.needle', parent: 'dial.needle' },
    ...nearArms,
    parts['torso.front'] && { id: 'torso.front', ...torsoSkin },
    // Behind the head and the eyes: the head hides where the far temple runs back, and shows it past its edge.
    parts['eyewear.far'] && { id: 'eyewear.far', parent: 'turn.eyewear' },
    {
      id: 'head',
      ...headLayer,
      opacity: mouth((shape) => shape === 'open'),
      frames: { default: null, slight: null, a: null },
      frameSwitch: { parameter: 'mouth.open', steps: [[0.15, 'slight'], [0.455, 'a']] },
    },
    { id: 'head.ee', ...headLayer, opacity: mouth((shape) => shape === 'ee') },
    { id: 'head.oh', ...headLayer, opacity: mouth((shape) => shape === 'oh') },
    parts['head.flat'] && { id: 'head.flat', ...headLayer, opacity: mouth((shape) => shape === 'flat') },
    parts['head.frown'] && { id: 'head.frown', ...headLayer, opacity: mouth((shape) => shape === 'frown') },
    parts['head.smile'] && { id: 'head.smile', ...headLayer, opacity: mouth((shape) => shape === 'smile') },
    // A blink masks the eye, as lids do: the whites, pupils and glints keep their size and show only through the
    // opening, the whites' own shape closing to the shut line, which is never drawn itself.
    { id: 'eye.opening', source: 'eye.whites', parent: 'eyes.blink', opacity: { axes: ['eyes.open'], keyforms: [[0], [0], [0], [0], [0]] } },
    { id: 'eye.whites', parent: 'eyes.smile', clip: 'eye.opening', opacity: eyeShown },
    { id: 'eye.irises', parent: 'gaze', clip: 'eye.opening', opacity: eyeShown },
    parts['eye.glints'] && { id: 'eye.glints', parent: 'glint', clip: 'eye.opening', opacity: eyeShown },
    // The lid is nearer than the eyeball: the iris slides under its line.
    parts['eye.rim'] && { id: 'eye.rim', parent: 'eyes.blink', opacity: eyeShown },
    { id: 'eye.lids', parent: 'turn.eyes', opacity: { axes: ['eyes.open'], keyforms: [[1], [1], [0], [0], [0]] } },
    hasBrows && { id: 'brow.r', parent: 'brow.r' },
    hasBrows && { id: 'brow.l', parent: 'brow.l' },
    parts.eyewear && { id: 'eyewear', parent: 'turn.eyewear' },
    parts['eyewear.lens'] && { id: 'eyewear.lens', parent: 'turn.eyewear' },
    parts['eyewear.shine'] && { id: 'eyewear.shine', parent: 'shine', clip: 'eyewear.lens' },
    // The same pixels, and the same deformation, as the head under it: only the eyewear goes behind.
    parts.snout && { id: 'snout', ...headLayer },
    parts['arm.r.front'] && { id: 'arm.r.front', ...skinned('r') },
    parts['arm.l.front'] && { id: 'arm.l.front', ...skinned('l') },
  ].filter(Boolean).map((layer, order) => ({ order, frames: { default: null }, ...layer }));

  return {
    rig: {
      schemaVersion: 'robla-avatar-v2',
      id,
      name,
      canvas,
      ...(!hasBrows && { absent: ['brows'] }),
      ...(mouthMechanics && { mouthMechanics }),
      parameters,
      nodes: [body, neck, ...face, ...arms, ...tail, ...dial],
      // Node, layer and physics ids share nothing: a layer is named after its role with an `art.` prefix.
      layers: layers.map(({ source, ...layer }) => ({ ...layer, id: `art.${layer.id}`, ...(layer.clip && { clip: `art.${layer.clip}` }) })),
      physics,
      parallax,
    },
    skin: Object.fromEntries(layers.map((layer) => [`art.${layer.id}`, layer.id === 'head' ? parts.head : { default: parts[layer.source ?? layer.id] }])),
  };
}
