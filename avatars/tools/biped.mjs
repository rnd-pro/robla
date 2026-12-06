// The standard rig of an upright character: a character gives its layer images by role and a few anchor points, and
// gets a rig that declares every input of the engine: a head turn split into depths, a face (blink, gaze with a
// steadier eye glint, squint, brows, mouth positions and corners), a breathing and turning body, two arms and a
// swinging tail.
//
// Roles (all required unless marked): torso (neck included), arm.r, arm.l (the torso's palette; an arm in front of
// the torso has no outline at its shoulder end), head (frames default, slight, a), head.ee, head.oh (all of one palette),
// eye.whites, eye.irises (no glint), eye.glints (optional), eye.rim (optional: the lid line of the open eye, drawn
// over iris and glint), eye.lids (closed), brow.r, brow.l, tail (optional),
// eyewear (optional) with eyewear.far (the far temple, drawn behind the head), eyewear.lens (the lens shapes) and
// eyewear.shine (reflections reaching past the lenses),
// snout (optional: the part of the head that stands in front of the eyewear).
// "r" is the character's right: the left side of the screen.
//
// Anchors, canvas units: head { center, half, muzzle: [x, y, radius], pivot }, mouthCorner, eyes { top, shut },
// brow.r / brow.l { rect, inner: 'right' | 'left' }, torso { center, half, chest, waist, feet }, arm.r / arm.l
// { shoulder, elbow, hand, behind (optional: the far arm of a turned character, drawn behind the torso) },
// tail { root, middle, tip, end } with a tail.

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

/** Every combination of the axes' keys, the first axis changing slowest, as the format stores keyforms. */
const combinations = (axes, keysOf) => axes.reduce(
  (all, id) => all.flatMap((values) => keysOf(id).map((key) => ({ ...values, [id]: key }))),
  [{}],
);

export function bipedRig({ id, name, canvas, anchors, parts }) {
  let { head, mouthCorner, eyes, torso } = anchors;
  let unitX = canvas.width / 1024;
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
  let turn = (depth) => {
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
  let corner = warp('mouth.corner', 'turn.head', headRect, 14, 14, ['mouth.form'], (x, y, v) => {
    let pull = (v['mouth.form'] - 0.2) * bell(x, y, mouthCorner, 75 * unitX);
    return [-9 * unitX * pull, -28 * unitX * pull];
  });

  let brows = ['r', 'l'].map((side) => {
    let { rect, inner } = anchors[`brow.${side}`];
    return warp(`brow.${side}`, 'turn.brows', rect, 2, 1, ['brows.y', 'brows.angle'], (x, y, v) => {
      let along = Math.min(1, Math.max(0, (x - rect[0]) / rect[2]));
      let near = inner === 'right' ? along : 1 - along;
      return [0, unitX * (-22 * v['brows.y'] + v['brows.angle'] * (24 * near - 8))];
    });
  });

  let eyeCentre = head.center[0];
  let face = [
    turn('head'), corner,
    turn('eyes'),
    bone('eyes.smile', 'turn.eyes', [eyeCentre, eyes.top], ['eyes.smile'], (v) => ({ scaleY: 1 - 0.3 * v['eyes.smile'] })),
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
    ...(parts.eyewear ? [turn('eyewear')] : []),
    ...(parts['eyewear.shine'] ? [bone('shine', 'turn.eyewear', head.center, ['head.yaw', 'head.pitch', 'body.yaw'], (v) => ({
      x: unitX * (SHINE.head * v['head.yaw'] + SHINE.body * v['body.yaw']),
      y: unitX * SHINE.nod * v['head.pitch'],
    }))] : []),
  ];

  let arms = ['r', 'l'].flatMap((side) => {
    let { shoulder, elbow } = anchors[`arm.${side}`];
    // Positive opens the arm out to its own side: clockwise on screen for the character's right arm.
    let out = side === 'r' ? 1 : -1;
    let raised = side === 'r';
    // An arm comes in only a little before it covers the belly or disappears behind it.
    let wave = (v) => v[`arm.${side}.wave`] * (v[`arm.${side}.wave`] < 0 ? 0.35 : 1);
    return [
      bone(`arm.${side}`, 'torso', shoulder, raised ? ['arm.r', 'arm.r.wave'] : ['arm.l.wave'], (v) => ({
        angle: out * (34 * (raised ? v['arm.r'] : 0) + 9 * wave(v)),
      })),
      bone(`forearm.${side}`, `arm.${side}`, elbow, [`arm.${side}.wave`, `arm.${side}.swing`], (v) => ({
        angle: out * 15 * wave(v) + 7 * v[`arm.${side}.swing`],
      })),
    ];
  });

  let tail = parts.tail ? [
    bone('tail0', 'torso', anchors.tail.root, ['tail.sway0', 'breath'], (v) => ({ angle: 4 * v['tail.sway0'] + 1.5 * v.breath })),
    bone('tail1', 'tail0', anchors.tail.middle, ['tail.sway1'], (v) => ({ angle: 7 * v['tail.sway1'] })),
    bone('tail2', 'tail1', anchors.tail.tip, ['tail.sway2'], (v) => ({ angle: 9 * v['tail.sway2'] })),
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
    let { hand } = anchors[`arm.${side}`];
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
  let headLayer = { parent: 'mouth.corner' };
  // An arm in front of the torso joins it without a line; one behind it is separated by the torso's own outline.
  let [farArms, nearArms] = [true, false].map((far) => ['r', 'l']
    .filter((side) => Boolean(anchors[`arm.${side}`].behind) === far)
    .map((side) => ({ id: `arm.${side}`, ...skinned(side) })));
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
      parent: 'torso',
      bind: [['neck', { near: [...head.pivot, 50 * unitX, 190 * unitX] }], ['torso', 'rest']],
      parallax: { id: 'skin.body', root: [0, 1, 0.3] },
    },
    ...nearArms,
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
  ].filter(Boolean).map((layer, order) => ({ order, frames: { default: null }, ...layer }));

  return {
    rig: {
      schemaVersion: 'robla-avatar-v2',
      id,
      name,
      canvas,
      parameters,
      nodes: [body, neck, ...face, ...arms, ...tail],
      // Node, layer and physics ids share nothing: a layer is named after its role with an `art.` prefix.
      layers: layers.map((layer) => ({ ...layer, id: `art.${layer.id}`, ...(layer.clip && { clip: `art.${layer.clip}` }) })),
      physics,
      parallax,
    },
    skin: Object.fromEntries(layers.map((layer) => [`art.${layer.id}`, layer.id === 'head' ? parts.head : { default: parts[layer.id] }])),
  };
}
