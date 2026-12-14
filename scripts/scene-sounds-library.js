// The scene sound library's tracks and sounds: each sound a set of variant clips (files made by scene-sounds.mjs)
// and how a scene uses it by default (the source fields the editor fills in when the sound is added).
export const TRACKS = [
  {
    id: 'ambience',
    label: 'Ambience',
    gain: 0.8,
    duck: true,
  },
  {
    id: 'birds',
    label: 'Birds',
    gain: 0.9,
    duck: true,
  },
  {
    id: 'foley',
    label: 'Foley',
    gain: 1,
  },
];
export const SOUNDS = [
  {
    id: 'forest-bed',
    label: 'Forest bed',
    clips: [
      'forest-bed',
    ],
    use: {
      track: 'ambience',
      trigger: 'start',
      loop: true,
      gain: 0.55,
      fadeInMs: 2500,
      fadeOutMs: 1500,
    },
  },
  {
    id: 'wind',
    label: 'Gentle wind',
    clips: [
      'wind',
    ],
    use: {
      track: 'ambience',
      trigger: 'start',
      loop: true,
      gain: 0.35,
      fadeInMs: 3000,
      fadeOutMs: 1500,
    },
  },
  {
    id: 'warbler',
    label: 'Warbler',
    clips: [
      'warbler-1',
      'warbler-2',
      'warbler-3',
    ],
    use: {
      track: 'birds',
      trigger: 'random',
      every: [
        5000,
        11000,
      ],
      gain: 0.5,
      range: 6,
      vary: {
        gain: [
          0.6,
          1,
        ],
        pitch: [
          0.96,
          1.05,
        ],
      },
    },
  },
  {
    id: 'whistler',
    label: 'Whistler',
    clips: [
      'whistle-1',
      'whistle-2',
    ],
    use: {
      track: 'birds',
      trigger: 'random',
      every: [
        7000,
        14000,
      ],
      gain: 0.45,
      range: 6,
      vary: {
        gain: [
          0.7,
          1,
        ],
        pitch: [
          0.97,
          1.03,
        ],
      },
    },
  },
  {
    id: 'trill',
    label: 'Trill',
    clips: [
      'trill-1',
      'trill-2',
    ],
    use: {
      track: 'birds',
      trigger: 'random',
      every: [
        9000,
        16000,
      ],
      gain: 0.35,
      range: 6,
      vary: {
        gain: [
          0.6,
          1,
        ],
        pitch: [
          0.95,
          1.04,
        ],
      },
    },
  },
  {
    id: 'dove',
    label: 'Far dove',
    clips: [
      'dove-1',
    ],
    use: {
      track: 'birds',
      trigger: 'random',
      every: [
        12000,
        20000,
      ],
      gain: 0.4,
      range: 10,
      vary: {
        gain: [
          0.7,
          1,
        ],
        pitch: [
          0.98,
          1.02,
        ],
      },
    },
  },
  {
    id: 'fern-rustle',
    label: 'Fern rustle',
    clips: [
      'fern-rustle-1',
      'fern-rustle-2',
      'fern-rustle-3',
    ],
    use: {
      track: 'foley',
      trigger: 'random',
      every: [
        6000,
        12000,
      ],
      gain: 0.4,
      range: 2,
      vary: {
        gain: [
          0.5,
          1,
        ],
        pitch: [
          0.9,
          1.1,
        ],
      },
    },
  },
  {
    id: 'wing',
    label: 'Wing',
    clips: [
      'wing-raise',
      'wing-flap-1',
      'wing-flap-2',
    ],
    use: {
      track: 'foley',
      trigger: 'gesture',
      gain: 0.6,
      range: 4,
    },
  },
];
