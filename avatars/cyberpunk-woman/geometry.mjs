// Where the parts of the Cyberpunk Woman are, measured on her master (canvas units, 1728x2592; x to the right, y down;
// "r" is her right, the left of the picture).

export const HEAD = {
  center: [855, 620],
  half: 300,
  muzzle: [852, 745, 170],
  pivot: [855, 1010],
};

/**
 * The open eyes' openings (outer corner, upper lid, inner corner, lower lid), iris circles [cx, cy, r] (fitted to the
 * iris edges of the edit with the whole iris; its lower half lies on the master's within 1 px) and the circles the eye
 * white's edit covers: the iris with its dark rim grown 3 px, and the circle drawn before it (3 px higher).
 */
export const EYES = {
  r: {
    opening: [
      [697, 581], [710, 575], [720, 571], [730, 569], [740, 569], [750, 570], [760, 572], [770, 576], [780, 581], [787, 587],
      [790, 594], [780, 595], [770, 597], [760, 598], [750, 599], [740, 598], [730, 596], [720, 593], [710, 589], [700, 584],
    ],
    iris: [742, 580, 22],
    cover: [[742, 580, 25], [743, 577, 25]],
    // The liner's wing reaches out past the outer corner.
    wing: [[660, 548], [700, 566], [697, 581], [684, 578], [664, 556]],
    band: [743, 584, 72, 34],
  },
  l: {
    opening: [
      [925, 592], [935, 584], [945, 577], [955, 572], [965, 569], [975, 568], [985, 569], [995, 572], [1005, 576], [1015, 580],
      [1022, 584], [1010, 590], [1000, 594], [990, 596], [980, 597], [970, 597], [960, 596], [950, 595], [940, 594], [930, 594],
    ],
    iris: [972.5, 579.5, 22],
    cover: [[972.5, 579.5, 25], [973, 577, 25]],
    wing: [[1056, 552], [1018, 572], [1022, 584], [1034, 580], [1052, 560]],
    band: [973, 582, 72, 34],
  },
  top: 568,
  shut: 596,
};

export const BROWS = {
  r: {
    rect: [595, 460, 260, 105],
    inner: 'right',
    reach: 0.6,
    // The brow's hairs, clear of the implant beside it.
    shape: [[648, 520], [668, 500], [700, 488], [760, 485], [815, 497], [834, 520], [832, 546], [790, 546], [720, 532], [675, 540], [652, 544]],
  },
  l: {
    rect: [855, 465, 270, 100],
    inner: 'left',
    reach: 0.6,
    shape: [[872, 520], [898, 503], [960, 492], [1030, 496], [1062, 504], [1066, 526], [1030, 526], [960, 532], [900, 544], [874, 546]],
  },
};

export const NOSE = [
  [818, 590], [892, 590], [905, 660], [925, 712], [930, 748], [900, 776], [855, 782], [810, 776], [782, 748], [788, 712], [806, 660],
];

/** The mouth and chin patch: above, its edges blend into the cheeks; below, the jaw line of each mouth cuts it. */
export const MOUTH = {
  patch: [[760, 784], [955, 784], [1028, 846], [1040, 1030], [690, 1030], [705, 846]],
  // The closed smile keeps the master's chin: its patch ends above it.
  smile: [[760, 790], [955, 790], [1012, 832], [992, 896], [860, 912], [725, 896], [705, 832]],
  // How far each open mouth drops the chin below the master's jaw line.
  drop: {
    a: 24,
    oh: 10,
  },
};

/** The jaw line, from under the ear lobe round the chin to the hair on her left. */
export const JAW = [
  [540, 740], [600, 800], [640, 850], [680, 880], [700, 895], [720, 912], [750, 935], [790, 957], [830, 968], [860, 971],
  [890, 969], [920, 962], [960, 942], [990, 920], [1020, 890], [1035, 870], [1050, 840], [1100, 760], [1200, 700],
];

/** The visor: glass, frame, glow and its mount on the hair. */
export const VISOR = [
  [876, 586], [902, 540], [1100, 522], [1156, 540], [1158, 604], [1106, 622], [1036, 680], [936, 682], [898, 642],
];

export const VISOR_MOUNT = [[1100, 536], [1158, 538], [1160, 606], [1102, 612]];

export const EAR = {
  shape: [
    [561, 524], [583, 530], [592, 555], [599, 605], [608, 668], [605, 730], [589, 744], [567, 732], [561, 705],
    [549, 661], [539, 630], [520, 590], [522, 572], [533, 549],
  ],
  hoop: [596, 742, 27, 40],
  piercing: [597, 712],
};

/** The head as the face layer holds it: scalp, face and ear side, above the jaw. */
export const FACE = [
  [600, 150], [860, 120], [1100, 170], [1160, 330], [1170, 560], [1150, 720], [1100, 860], [1040, 900], [960, 990],
  [760, 990], [680, 930], [620, 860], [560, 780], [505, 640], [520, 400],
];

/** Her shaved temple and the implant down her cheek: skin and metal of the face, never hair. */
export const IMPLANT = [
  [575, 345], [740, 345], [755, 380], [675, 465], [670, 550], [695, 670], [712, 790], [730, 950], [620, 950],
  [600, 810], [610, 580], [570, 490],
];

/** Where her forehead runs on under the crown's hair: the only skin a swinging lock uncovers. */
export const FOREHEAD = [[700, 330], [850, 230], [1010, 290], [1020, 520], [700, 520]];

/**
 * Her hair: `back` holds all of it; `front` is where it lies over the head and face, shared out between the masses by
 * their (overlapping) regions: crown, her right side swept back, her left side down past the cheek.
 */
export const HAIR = {
  front: [
    [400, 470], [420, 260], [540, 160], [700, 50], [960, 30], [1140, 110], [1290, 320], [1375, 520], [1395, 760],
    [1365, 960], [1270, 1000], [1120, 985], [1040, 940], [980, 900], [760, 900], [660, 820], [600, 620], [560, 560],
    [470, 565],
  ],
  crown: [[480, 120], [1000, 0], [1220, 160], [1140, 380], [980, 470], [700, 420], [600, 330]],
  swept: [[360, 260], [560, 160], [700, 380], [700, 640], [560, 700], [360, 600]],
  side: [[1000, 250], [1260, 200], [1450, 600], [1420, 1050], [1000, 1050], [940, 600]],
  back: [[300, 300], [520, 60], [1000, 0], [1300, 200], [1450, 600], [1450, 1300], [300, 1300]],
};

/** Where her neon glows: implant, visor, shoulder chevrons. */
export const GLOW = [
  [[560, 330], [720, 330], [720, 1180], [560, 1180]],
  [[870, 515], [1165, 515], [1165, 690], [870, 690]],
  [[300, 1140], [470, 1140], [470, 1290], [300, 1290]],
  [[1260, 1140], [1440, 1140], [1440, 1290], [1260, 1290]],
];

/** The body: its upper edge runs over the shoulders, the collar's tips and the neck under the jaw. */
export const BODY = [
  [0, 2592], [0, 1330], [90, 1230], [200, 1175], [330, 1150], [400, 1140], [425, 1080], [445, 1010], [462, 955],
  [560, 975], [655, 985], [690, 920], [700, 820], [1040, 820], [1045, 920], [1055, 990], [1160, 985], [1280, 975],
  [1300, 1060], [1330, 1135], [1420, 1150], [1560, 1200], [1660, 1300], [1728, 1360], [1728, 2592],
];
export const NECK = {
  columns: [700, 1045],
  // Its outline where the chin hides it.
  sides: [738, 1008],
  top: 800,
};

export const TORSO = {
  center: 864,
  half: 640,
  chest: 1350,
  waist: 2300,
  feet: 2900,
};

/**
 * The arms at rest, relaxed at her sides (sleeve and hand, shoulder to fingertips, as the relaxed-arm edits draw them;
 * the canvas ends below her fingertips), and their joints measured on those arms.
 */
export const ARMS = {
  r: {
    shape: [
      [0, 1180], [240, 1150], [330, 1200], [350, 1330], [345, 1500], [340, 1700], [325, 1900], [305, 2100], [290, 2300],
      // Below the wrist the inner edge follows her hip's outline: the edit draws a strip of the hip beside the fingers,
      // which would swing away with the hand.
      [280, 2440], [277, 2476], [269, 2508], [263, 2540], [256, 2592], [0, 2592],
    ],
    shoulder: [225, 1290],
    elbow: [200, 1820],
    wrist: [175, 2370],
    hand: [170, 2490],
  },
  l: {
    shape: [
      [1728, 1180], [1488, 1150], [1398, 1200], [1375, 1330], [1370, 1500], [1365, 1700], [1360, 1900], [1360, 2100],
      [1360, 2300], [1355, 2440], [1350, 2592], [1728, 2592],
    ],
    shoulder: [1500, 1290],
    elbow: [1500, 1820],
    wrist: [1455, 2360],
    hand: [1450, 2480],
  },
};

/** The master's arms (hands on the jacket): in the rest frame the relaxed-arm edits replace them. */
export const MASTER_ARMS = {
  r: [
    [215, 1240], [300, 1250], [345, 1330], [350, 1500], [355, 1700], [365, 1880], [400, 1910], [520, 1910], [615, 1930],
    [725, 2050], [730, 2210], [690, 2295], [560, 2295], [420, 2250], [330, 2200], [290, 2300], [230, 2300], [130, 2190],
    [20, 2100], [0, 1950], [30, 1700], [80, 1500], [120, 1330],
  ],
  l: [
    [1513, 1240], [1428, 1250], [1383, 1330], [1378, 1500], [1373, 1700], [1363, 1880], [1328, 1910], [1208, 1910],
    [1113, 1930], [1003, 2050], [998, 2210], [1038, 2295], [1168, 2295], [1308, 2250], [1398, 2200], [1438, 2300],
    [1498, 2300], [1598, 2190], [1708, 2100], [1728, 1950], [1698, 1700], [1648, 1500], [1608, 1330],
  ],
};
