// What the Scene workspace's panels show of a scene document: the timeline's tracks and the scene layers tree. Pure;
// the ids are the item keys of scene-edits.js, so a choice in either names the item to select or edit.
import { frameOf, TIMELINE_FPS } from './scene-edits.js';
import { soundTimeline, soundTreeGroup } from './scene-sound-edits.js';

/** How long a key or cue is drawn on the timeline, in frames. */
const MARK_FRAMES = 6;

/**
 * The timeline's tracks for a composition: the camera keys, each layer with keys, each actor's cues and each sound
 * track's sources; with a marker at the rest frame.
 *
 * @param {any} doc
 * @param {'desktop' | 'portrait'} composition
 * @param {{ camera: string, rest: string, cueKinds: Record<string, string> }} text
 */
export function timelineOf(doc, composition, text) {
  let mark = (id, atMs, label) => ({
    id,
    start: frameOf(atMs),
    end: frameOf(atMs) + MARK_FRAMES,
    label,
  });
  let { camera, restAtMs = 0 } = doc.compositions[composition];
  return {
    fps: TIMELINE_FPS,
    duration: frameOf(doc.durationMs),
    tracks: [
      {
        id: 'camera',
        type: 'video',
        label: text.camera,
        clips: camera.keys.map((key, index) => mark(`key:camera:${index}`, key.atMs, `${key.x}, ${key.y}, ${key.z}`)),
      },
      ...doc.layers.filter((layer) => layer.keys?.length).map((layer) => ({
        id: `layer:${layer.id}`,
        type: 'effect',
        label: layer.id,
        clips: layer.keys.map((key, index) => mark(`key:layer:${layer.id}:${index}`, key.atMs, layer.id)),
      })),
      ...doc.actors.map((actor) => ({
        id: `actor:${actor.id}`,
        type: 'voice',
        label: actor.id,
        clips: (doc.cues ?? []).filter((cue) => cue.actor === actor.id).map((cue) => mark(`cue:${cue.id}`, cue.atMs, `${text.cueKinds[cue.kind]} ${cue.kind === 'line' ? cue.turn : JSON.stringify(cue.value)}`)),
      })),
      ...soundTimeline(doc, frameOf),
    ],
    markers: [
      {
        frame: frameOf(restAtMs),
        label: text.rest,
      },
    ],
  };
}

/**
 * The scene layers tree: the scene and camera, the layers far to near, the actors, the atmosphere and the sound
 * tracks with their sources, each with its preview visibility and, for layers, its depth order.
 *
 * @param {any} doc
 * @param {Set<string>} hidden
 * @param {any} text EDITOR_TEXT.scene
 */
export function sceneTreeItems(doc, hidden, text) {
  let visibility = (key) => ({
    id: 'visibility',
    icon: hidden.has(key) ? 'visibility_off' : 'visibility',
    label: hidden.has(key) ? text.show : text.hide,
    pressed: !hidden.has(key),
  });
  let group = (id, label, icon, children) => ({
    id: `group:${id}`,
    label,
    icon,
    badges: [`${children.length}`],
    children,
  });
  let layers = [...doc.layers].sort((a, b) => b.depth - a.depth).map((layer) => ({
    id: `layer:${layer.id}`,
    label: layer.id,
    icon: 'image',
    badges: [`${layer.depth}`],
    actions: [
      visibility(`layer:${layer.id}`),
      {
        id: 'farther',
        icon: 'arrow_upward',
        label: text.farther,
      },
      {
        id: 'nearer',
        icon: 'arrow_downward',
        label: text.nearer,
      },
    ],
  }));
  let atmosphere = [
    ...(doc.atmosphere?.fog ?? []).map((fog) => ({
      id: `fog:${fog.id}`,
      label: fog.id,
      icon: 'foggy',
      badges: [`${fog.depth}`],
      actions: [visibility(`fog:${fog.id}`)],
    })),
    ...(doc.atmosphere?.dust ?? []).map((dust) => ({
      id: `dust:${dust.id}`,
      label: dust.id,
      icon: 'grain',
      badges: [`${dust.depth}`],
      actions: [visibility(`dust:${dust.id}`)],
    })),
  ];
  return [
    {
      id: 'scene',
      label: doc.title || doc.id,
      icon: 'landscape',
    },
    {
      id: 'camera',
      label: text.groups.camera,
      icon: 'videocam',
    },
    group('layers', text.groups.layers, 'stacks', layers),
    group('actors', text.groups.actors, 'face', doc.actors.map((actor) => ({
      id: `actor:${actor.id}`,
      label: actor.id,
      icon: 'face',
      badges: [`${actor.depth}`],
    }))),
    {
      ...group('atmosphere', text.groups.atmosphere, 'cloud', atmosphere),
      actions: [
        {
          id: 'add-fog',
          icon: 'add',
          label: text.addFog,
        },
        {
          id: 'add-dust',
          icon: 'grain',
          label: text.addDust,
        },
      ],
    },
    soundTreeGroup(doc, visibility, text),
  ];
}
