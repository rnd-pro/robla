// A small valid `robla-scene-v1` document for the scene tests: two plates, one actor between them, fog and dust,
// a camera dolly, a crossing foreground and one cue of each kind. Each call returns a fresh copy to change.

export function sceneFixture() {
  return {
    schemaVersion: 'robla-scene-v1',
    id: 'test-scene',
    title: 'Test scene',
    durationMs: 10000,
    loop: true,
    assets: [
      {
        id: 'sky',
        src: 'layers/sky.png',
        width: 64,
        height: 32,
        origin: 'generated',
      },
      {
        id: 'grass',
        src: 'layers/grass.png',
        width: 64,
        height: 16,
        variants: [
          {
            src: 'layers/grass-32.png',
            width: 32,
            height: 8,
          },
        ],
        origin: 'derived',
        recipes: ['recipe/studio-matte@1.0.0'],
      },
    ],
    layers: [
      {
        id: 'sky',
        asset: 'sky',
        depth: 50,
        x: -100,
        y: -50,
        width: 1800,
      },
      {
        id: 'grass',
        asset: 'grass',
        depth: 1.5,
        x: 600,
        y: 700,
        width: 1200,
        crossing: 'host',
        keys: [
          {
            atMs: 0,
            dx: 0,
          },
          {
            atMs: 5000,
            dx: -800,
            opacity: 0.5,
          },
          {
            atMs: 10000,
            dx: 0,
          },
        ],
      },
    ],
    actors: [
      {
        id: 'host',
        avatar: 'test-host',
        src: 'avatars/test-host/avatar.json',
        depth: 3,
        x: 800,
        bottom: 880,
        height: 600,
        mood: 'idle',
        gaze: 'pointer',
      },
    ],
    atmosphere: {
      clear: [0.8, 0.7, 0.6],
      haze: {
        colour: [0.9, 0.8, 0.7],
        perDepth: 0.03,
        max: 0.5,
      },
      fog: [
        {
          id: 'fog',
          depth: 6,
          colour: [0.9, 0.9, 0.9],
          band: [0.6, 0.15, 0.8],
        },
      ],
      dust: [
        {
          id: 'motes',
          depth: 2,
          count: 40,
          size: [2, 5],
          colour: [1, 0.95, 0.8],
          drift: [0.01, -0.02],
        },
      ],
    },
    cues: [
      {
        id: 'smile',
        atMs: 1000,
        kind: 'mood',
        actor: 'host',
        value: 'happy',
      },
      {
        id: 'hello',
        atMs: 2000,
        kind: 'line',
        actor: 'host',
        turn: '010-hello',
      },
      {
        id: 'look-up',
        atMs: 4000,
        kind: 'look',
        actor: 'host',
        value: [0.3, -0.4],
      },
      {
        id: 'wave',
        atMs: 6000,
        kind: 'gesture',
        actor: 'host',
        value: 'wave',
      },
      {
        id: 'look-back',
        atMs: 8000,
        kind: 'look',
        actor: 'host',
        value: null,
      },
    ],
    interaction: {
      pointer: {
        reach: 40,
      },
      tilt: {
        reach: 30,
        optional: true,
      },
    },
    compositions: {
      desktop: {
        stage: {
          width: 1600,
          height: 900,
        },
        safe: {
          x: 200,
          y: 80,
          width: 1200,
          height: 760,
        },
        restAtMs: 0,
        camera: {
          focusDepth: 3,
          keys: [
            {
              atMs: 0,
              x: -100,
              y: 0,
              z: 0,
            },
            {
              atMs: 5000,
              x: 100,
              y: -10,
              z: 0.8,
            },
            {
              atMs: 10000,
              x: -100,
              y: 0,
              z: 0,
            },
          ],
        },
      },
      portrait: {
        maxAspect: 0.8,
        stage: {
          width: 900,
          height: 1600,
        },
        restAtMs: 0,
        camera: {
          focusDepth: 3,
          keys: [
            {
              atMs: 0,
              x: -50,
              y: 0,
              z: 0,
            },
          ],
        },
        place: {
          grass: {
            x: 100,
            y: 1300,
            width: 1000,
          },
          host: {
            x: 450,
            bottom: 1450,
            height: 900,
          },
        },
      },
    },
    motion: {
      reduced: {
        dust: 'still',
      },
    },
    fallback: {
      posters: {
        desktop: 'posters/desktop.png',
        portrait: 'posters/portrait.png',
      },
    },
  };
}

/** The fixture with a sound part: a looping bed, birds at a place, a rustle bound to a layer and a wing on the actor. */
export function soundSceneFixture() {
  let scene = sceneFixture();
  scene.sound = {
    gain: 0.9,
    duck: {
      gain: 0.3,
      attackMs: 200,
      releaseMs: 800,
    },
    clips: [
      {
        id: 'bed',
        src: 'sounds/bed.m4a',
        durationMs: 4000,
        origin: 'synthesized',
      },
      {
        id: 'chirp-1',
        src: 'sounds/chirp-1.m4a',
        durationMs: 600,
        origin: 'synthesized',
      },
      {
        id: 'chirp-2',
        src: 'sounds/chirp-2.m4a',
        durationMs: 700,
        origin: 'synthesized',
      },
      {
        id: 'flap',
        src: 'sounds/flap.m4a',
        durationMs: 300,
        origin: 'synthesized',
      },
    ],
    tracks: [
      {
        id: 'ambience',
        gain: 0.8,
        duck: true,
      },
      {
        id: 'birds',
        duck: true,
      },
      {
        id: 'actions',
      },
    ],
    sources: [
      {
        id: 'bed',
        track: 'ambience',
        clips: ['bed'],
        trigger: 'start',
        loop: true,
        gain: 0.7,
      },
      {
        id: 'bird-left',
        track: 'birds',
        clips: ['chirp-1', 'chirp-2'],
        trigger: 'random',
        every: [1500, 3000],
        at: {
          x: 200,
          y: 300,
          depth: 12,
        },
        range: 6,
        vary: {
          gain: [0.5, 1],
          pitch: [0.95, 1.05],
        },
      },
      {
        id: 'rustle',
        track: 'actions',
        clips: ['chirp-1'],
        trigger: 'at',
        times: [3000, 7000],
        bind: 'grass',
        range: 3,
      },
      {
        id: 'wing',
        track: 'actions',
        clips: ['flap'],
        trigger: 'gesture',
        bind: 'host',
        range: 4,
      },
    ],
  };
  return scene;
}
