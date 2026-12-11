// The standard rig of an upright character: a character gives its layer images by role and a few anchor points, and
// gets a rig that declares every input of the engine: a head turn split into depths, a face (blink, gaze with a
// steadier eye glint, squint, brows, mouth positions and corners), a breathing and turning body, two arms and a
// swinging tail.
//
// Roles (all required unless marked): torso (neck included), arm.r, arm.l (the torso's palette; an arm in front of
// the torso has no outline at its shoulder end), head (frames default, slight, a), head.ee, head.oh (all of one palette),
// eye.whites, eye.irises (no glint), eye.glints (optional), eye.rim (optional: the lid line of the open eye, drawn
// over iris and glint), eye.lids (closed), brow.r, brow.l, tail (optional),
// torso.front (optional: the part of the body in front of the near arms and behind the head, as a scarf or a collar),
// eyewear (optional) with eyewear.far (the far temple, drawn behind the head), eyewear.lens (the lens shapes) and
// eyewear.shine (reflections reaching past the lenses),
// snout (optional: the part of the head that stands in front of the eyewear).
// A head of separate pieces (all optional, each on its own depth of the head turn): head.ears (pieces behind the head
// that turn the other way, as ear discs or a far bun), head.ears.front (their parts that lie over the head's edge, as
// bolts), head.antenna (a stiff appendage on a spring at its root, as an antenna, a feather or a sprout; drawn behind
// head.shell, which covers its root), head.shell (the head's outline piece behind the face) and head.rim (a frame
// around the face, as a visor rim or a hood edge). With these the head role is the face piece with its mouth.
// An arm of separate pieces replaces arm.r / arm.l: arm.<side>.upper, arm.<side>.fore and arm.<side>.hand on their
// bones, and the pins over the joints, arm.<side>.shoulder and arm.<side>.elbow (round, so they hide the turn).
// torso.gauge (optional): a pointer on the body that swings with speech and breath, as a dial needle.
// "r" is the character's right: the left side of the screen.
//
// Anchors, canvas units: head { center, half, muzzle: [x, y, radius], pivot }, mouthCorner (or null), eyes { top, shut },
// brow.r / brow.l { rect, inner: 'right' | 'left' }, torso { center, half, chest, waist, feet }, arm.r / arm.l
// { shoulder, elbow, hand, behind (optional: the far arm of a turned character, drawn behind the torso) },
// tail { root, middle, tip, end } with a tail, head.antenna { root, angle (degrees at a full sway) } with an antenna,
// torso.gauge { pivot, speak, breath (degrees at mouth.open 1 and at a full breath) } with a gauge.
//
// `rigid: true` (or `{ depths }` overriding CUTOUT_DEPTHS) builds a cutout of stiff pieces (paper, card, wood, felt):
// every depth of the head turn slides as a whole instead of bending over the head, the body slides and breathes
// without bending, the neck stays on the body, and no layer gets inner parallax, which would smear a flat texture.

/** The head turn by depth, canvas units on a 1024 wide canvas at a full turn: shift of the whole layer, extra shift
 * of its middle, extra shift at the muzzle. */
const DEPTHS = {
  head: [6, 14, 14],
  eyes: [13, 14, 6],
  irises: [16, 14, 6],
  brows: [19, 14, 4],
  eyewear: [27, 14, 8],
  ears: [-8, 0, 0],
  shell: [4, 6, 0],
  rim: [8, 14, 8],
};
/** The head turn of a rigid cutout, canvas units on a 1024 wide canvas at a full turn: each depth slides as a whole;
 * a negative one lies behind the head and slides the other way. Near pieces slide further. */
const CUTOUT_DEPTHS = {
  ears: -8,
  shell: 6,
  head: 14,
  rim: 16,
  eyes: 18,
  irises: 21,
  brows: 23,
  eyewear: 27,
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

/** Every combination of the axes' keys, the first axis changing slowest, as the format stores keyforms. */
const combinations = (axes, keysOf) => axes.reduce(
  (all, id) => all.flatMap((values) => keysOf(id).map((key) => ({ ...values, [id]: key }))),
  [{}],
);

export function bipedRig({ id, name, canvas, anchors, parts, rigid = false }) {
  let { head, mouthCorner, eyes, torso } = anchors;
  let unitX = canvas.width / 1024;
  let cutout = rigid && {
    ...CUTOUT_DEPTHS,
    ...rigid.depths,
  };
  let segmented = (side) => Boolean(parts[`arm.${side}.upper`]);
  let parameters = [
    unit('breath'),
    // Open and closed eyes swap in one narrow step: a cross-fade would show both, half transparent.
    unit('eyes.open', 1, [0, 0.199, 0.2, 0.35, 1]),
    unit('eyes.smile'),
    unit('mouth.open', 0, [0, 0.149, 0.15, 1]),
    parameter('mouth.form', -1, 1, 0.2, [-1, -0.3, -0.299, 0, 0.499, 0.5, 1]),
    signed('brows.y'),
    signed('brows.angle'),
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
    ...(parts['head.antenna'] ? [signed('antenna.sway')] : []),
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
  // The body turns and breathes above the feet, which stay planted; a stiff one slides and stretches a little upwards.
  let body = cutout ? bone('torso', null, [torso.center, torso.feet], ['body.yaw', 'breath', 'head.yaw'], (v) => ({
    x: unitX * 14 * (v['body.yaw'] + 0.3 * v['head.yaw']),
    scaleY: 1 + 0.012 * v.breath,
  })) : warp('torso', null, whole, 8, 14, ['body.yaw', 'breath', 'head.yaw'], (x, y, v) => {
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
  let turn = (depth) => {
    if (cutout) {
      let slide = cutout[depth];
      return bone(`turn.${depth}`, 'neck', head.center, ['head.yaw', 'head.pitch'], (v) => ({
        x: unitX * slide * v['head.yaw'],
        y: -unitX * 0.65 * slide * v['head.pitch'],
      }));
    }
    let [slide, curve, muzzle] = DEPTHS[depth];
    return warp(`turn.${depth}`, 'neck', headRect, 6, 6, ['head.yaw', 'head.pitch'], (x, y, v) => {
      let u = (x - head.center[0]) / head.half;
      let w = (y - head.center[1]) / head.half;
      let front = muzzle * bell(x, y, head.muzzle, head.muzzle[2]);
      return [
        unitX * v['head.yaw'] * (slide + curve * Math.max(0, 1 - 0.8 * u * u) + front),
        -unitX * v['head.pitch'] * 0.65 * (slide + curve * Math.max(0, 1 - 0.8 * w * w) + front),
      ];
    });
  };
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

  let brows = ['r', 'l'].map((side) => {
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

  let antenna = anchors['head.antenna'];
  let headPieces = [
    ...(parts['head.ears'] ? [turn('ears')] : []),
    ...(parts['head.shell'] ? [turn('shell')] : []),
    ...(parts['head.rim'] ? [turn('rim')] : []),
    ...(parts['head.antenna'] ? [
      bone('antenna', parts['head.shell'] ? 'turn.shell' : 'turn.head', antenna.root, ['antenna.sway'], (v) => ({
        angle: -(antenna.angle ?? 12) * v['antenna.sway'],
      })),
    ] : []),
  ];

  let face = [
    ...headPieces,
    turn('head'), corner, ...(jaw ? [jaw] : []),
    turn('eyes'),
    ...(gazeLiftNode ? [gazeLiftNode] : []),
    bone('eyes.smile', gazeLiftNode ? 'eyes.gazeLift' : 'turn.eyes', [eyeCentre, eyes.top], ['eyes.smile'], (v) => ({ scaleY: 1 - 0.3 * v['eyes.smile'] })),
    bone('eyes.blink', 'eyes.smile', [eyeCentre, eyes.shut], ['eyes.open'], (v) => ({ scaleY: 0.15 + 0.85 * v['eyes.open'] })),
    turn('irises'),
    bone('gaze', 'turn.irises', [eyeCentre, eyes.top], ['gaze.x', 'gaze.y'], (v) => ({
      x: 11 * unitX * v['gaze.x'],
      y: 8 * unitX * v['gaze.y'],
    })),
    bone('glint', 'turn.irises', [eyeCentre, eyes.top], ['gaze.x', 'gaze.y'], (v) => ({
      x: 3 * unitX * v['gaze.x'],
      y: 2 * unitX * v['gaze.y'],
    })),
    turn('brows'), ...brows,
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
        angle: (raised && forearmRaiseAngle ? forearmRaiseAngle * v['arm.r'] : 0) + forearmWaveAngle * wave(v) - 7 * v[`arm.${side}.swing`],
      })),
      ...(wrist ? [
        bone(`hand.${side}`, `forearm.${side}`, wrist, handAxes, (v) => ({
          angle: (raised && handRaiseAngle ? handRaiseAngle * v['arm.r'] : 0) + handWaveAngle * wave(v) - 5 * v[`arm.${side}.swing`],
        })),
      ] : []),
    ];
  });

  let tail = parts.tail ? [
    bone('tail0', 'torso', anchors.tail.root, ['tail.sway0', 'breath'], (v) => ({ angle: -4 * v['tail.sway0'] + 1.5 * v.breath })),
    bone('tail1', 'tail0', anchors.tail.middle, ['tail.sway1'], (v) => ({ angle: -7 * v['tail.sway1'] })),
    bone('tail2', 'tail1', anchors.tail.tip, ['tail.sway2'], (v) => ({ angle: -9 * v['tail.sway2'] })),
  ] : [];
  let gauge = anchors['torso.gauge'];
  let gaugeBone = parts['torso.gauge'] ? [
    bone('gauge', 'torso', gauge.pivot, ['mouth.open', 'breath'], (v) => ({
      angle: gauge.speak * v['mouth.open'] + gauge.breath * v.breath,
    })),
  ] : [];

  // A chain's angle output is positive when a segment swings to +x of its rest direction, and a bone's positive
  // angle turns the other way (clockwise on screen): bones driven by a chain (arms, tail, antenna) take the angle with
  // the opposite sign, so the piece trails behind a movement instead of leading it.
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
    // An upright appendage: no gravity, a spring that lags behind the head's turn, nod and tilt and wobbles back.
    ...(parts['head.antenna'] ? [chain('antenna', [
      ['head.yaw', 'x', 30],
      ['body.yaw', 'x', 40],
      ['head.pitch', 'y', -14],
      ['head.roll', 'angle', 7],
    ], { segments: 1, length: 100, direction: 180, gravity: 0, stiffness: 60, damping: 0.06 }, ['antenna.sway'])] : []),
  ];

  let shift = (key, axes, offset) => ({
    id: key,
    axes,
    keyforms: combinations(axes, keysOf).map((v) => offset(v).map((value) => round(value * unitX))),
  });
  let parallax = cutout ? [] : [
    shift('skin.body', ['body.yaw', 'breath'], (v) => [6 * v['body.yaw'], -4 * v.breath]),
    ...['r', 'l'].map((side) => shift(`skin.arm.${side}`, [`arm.${side}.wave`, `arm.${side}.swing`], (v) => [
      (side === 'r' ? -4 : 4) * v[`arm.${side}.wave`] + 4 * v[`arm.${side}.swing`], 0,
    ])),
    ...(parts.tail ? [shift('skin.tail', ['tail.sway1', 'body.yaw'], (v) => [7 * v['tail.sway1'], 4 * v['body.yaw']])] : []),
  ];

  let eyeShown = { axes: ['eyes.open'], keyforms: [[0], [0], [1], [1], [1]] };
  // A drawn vowel mouth replaces the open one while the vowel shapes it: stepped, and the head below it is hidden,
  // so two mouths never mix.
  let mouth = (shown) => ({
    axes: ['mouth.open', 'mouth.form'],
    keyforms: combinations(['mouth.open', 'mouth.form'], keysOf).map((v) => {
      let vowel = v['mouth.open'] >= 0.15 && (v['mouth.form'] >= 0.5 ? 'ee' : v['mouth.form'] <= -0.3 && 'oh');
      return [shown(vowel || 'open') ? 1 : 0];
    }),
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
  let headLayer = { parent: jaw ? 'mouth.jaw' : 'mouth.corner' };
  // Separate arm pieces, back to front: the hand under the forearm's end, the strips, and the pins over the joints.
  let armPieces = (side) => [
    ['hand', anchors[`arm.${side}`].wrist ? `hand.${side}` : `forearm.${side}`],
    ['fore', `forearm.${side}`],
    ['upper', `arm.${side}`],
    ['elbow', `forearm.${side}`],
    ['shoulder', `arm.${side}`],
  ].filter(([piece]) => parts[`arm.${side}.${piece}`]).map(([piece, parent]) => ({
    id: `arm.${side}.${piece}`,
    parent,
  }));
  // An arm in front of the torso joins it without a line; one behind it is separated by the torso's own outline.
  let [farArms, nearArms] = [true, false].map((far) => ['r', 'l']
    .filter((side) => Boolean(anchors[`arm.${side}`].behind) === far)
    .flatMap((side) => (segmented(side) ? armPieces(side) : [{ id: `arm.${side}`, ...skinned(side) }])));
  // A stiff neck stays on the body: the head turns over it instead of bending it.
  let torsoSkin = cutout ? { parent: 'torso' } : {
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
    parts['torso.gauge'] && { id: 'torso.gauge', parent: 'gauge' },
    ...nearArms,
    parts['torso.front'] && { id: 'torso.front', ...torsoSkin },
    // Behind the head and the eyes: the head hides where the far temple runs back, and shows it past its edge.
    parts['eyewear.far'] && { id: 'eyewear.far', parent: 'turn.eyewear' },
    parts['head.ears'] && { id: 'head.ears', parent: 'turn.ears' },
    parts['head.antenna'] && { id: 'head.antenna', parent: 'antenna' },
    parts['head.shell'] && { id: 'head.shell', parent: 'turn.shell' },
    parts['head.ears.front'] && { id: 'head.ears.front', parent: 'turn.ears' },
    {
      id: 'head',
      ...headLayer,
      opacity: mouth((shape) => shape === 'open'),
      frames: { default: null, slight: null, a: null },
      frameSwitch: { parameter: 'mouth.open', steps: [[0.15, 'slight'], [0.455, 'a']] },
    },
    { id: 'head.ee', ...headLayer, opacity: mouth((shape) => shape === 'ee') },
    { id: 'head.oh', ...headLayer, opacity: mouth((shape) => shape === 'oh') },
    parts['head.rim'] && { id: 'head.rim', parent: 'turn.rim' },
    { id: 'eye.whites', parent: 'eyes.blink', opacity: eyeShown },
    { id: 'eye.irises', parent: 'gaze', clip: 'eye.whites', opacity: eyeShown },
    parts['eye.glints'] && { id: 'eye.glints', parent: 'glint', clip: 'eye.whites', opacity: eyeShown },
    // The lid is nearer than the eyeball: the iris slides under its line.
    parts['eye.rim'] && { id: 'eye.rim', parent: 'eyes.blink', opacity: eyeShown },
    { id: 'eye.lids', parent: 'turn.eyes', opacity: { axes: ['eyes.open'], keyforms: [[1], [1], [0], [0], [0]] } },
    { id: 'brow.r', parent: 'brow.r' },
    { id: 'brow.l', parent: 'brow.l' },
    parts.eyewear && { id: 'eyewear', parent: 'turn.eyewear' },
    parts['eyewear.lens'] && { id: 'eyewear.lens', parent: 'turn.eyewear' },
    parts['eyewear.shine'] && { id: 'eyewear.shine', parent: 'shine', clip: 'eyewear.lens' },
    // The same pixels, and the same deformation, as the head under it: only the eyewear goes behind.
    parts.snout && { id: 'snout', ...headLayer },
    parts['arm.r.front'] && { id: 'arm.r.front', ...skinned('r') },
    parts['arm.l.front'] && { id: 'arm.l.front', ...skinned('l') },
  ].filter(Boolean).map(({ parallax: inner, ...layer }, order) => ({
    order,
    frames: { default: null },
    ...layer,
    ...(inner && !cutout && { parallax: inner }),
  }));

  return {
    rig: {
      schemaVersion: 'robla-avatar-v2',
      id,
      name,
      canvas,
      parameters,
      nodes: [body, neck, ...face, ...arms, ...tail, ...gaugeBone],
      // Node, layer and physics ids share nothing: a layer is named after its role with an `art.` prefix.
      layers: layers.map((layer) => ({ ...layer, id: `art.${layer.id}`, ...(layer.clip && { clip: `art.${layer.clip}` }) })),
      physics,
      parallax,
    },
    skin: Object.fromEntries(layers.map((layer) => [`art.${layer.id}`, layer.id === 'head' ? parts.head : { default: parts[layer.id] }])),
  };
}
