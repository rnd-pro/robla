// What the Scene workspace's panels show of a scene document: its status texts, the timeline's tracks and the scene
// layers tree. Pure; the ids are the item keys of scene-edits.js, so a choice in either names the item to select or
// edit.

import { placed } from '../../scene/format.js';
import { effectTreeItems } from './scene-effect-edits.js';
import { soundTimeline, soundTreeGroup } from './scene-sound-edits.js';

/**
 * The timeline's frame rate. The document keeps milliseconds; the timeline counts in frames of 50 ms: coarse enough
 * that symbiote-ui's widest zoom (half a pixel a frame, 10 px a second) fits a 24 s scene in 240 px, fine enough to
 * drag a key or cue in steps nobody notices.
 */
export const TIMELINE_VIEW_FPS = 20;
/** @param {number} ms */export const viewFrameOf = (ms) => Math.round((ms * TIMELINE_VIEW_FPS) / 1000);
/** @param {number} frame */
export const viewMsOf = (frame) => Math.round((frame * 1000) / TIMELINE_VIEW_FPS);

/** How long a key or cue is drawn on the timeline at least, in frames (100 ms). */
const MARK_FRAMES = 2;
/** The narrowest a key or cue is drawn on the timeline, in pixels, so that a pointer can choose it. */
const MARK_MIN_PX = 14;
/** Ruler steps in seconds, fine to coarse: the finest whose ticks and labels are far enough apart is drawn. */
const RULER_STEPS = [
  0.1,
  0.25,
  0.5,
  1,
  2,
  5,
  10,
  15,
  30,
  60,
];
/** How far apart ruler ticks and their labels are at least, in pixels. */
const RULER_SPACING = {
  tick: 8,
  label: 56,
};

/**
 * The texts of a scene tab's state: what the panels show instead of a scene (loading, none yet, failed to load), the
 * save state of the page's copy (saved, unsaved, saving, not saved) and the state of the folder checks (not run yet,
 * running, findings or none, outdated by a later save, failed). A state that does not apply has no text.
 *
 * @param {{ phase: string, loadError: string, dirty: boolean, errors: string[], saving: boolean, saveError: string, checkState: string, checkError: string, findings: any[] }} state
 * @param {any} text EDITOR_TEXT.scene
 */
export function sceneStatus(state, text) {
  let ready = state.phase === 'ready';
  let saveState = !ready ? '' : state.saving ? 'saving' : state.saveError ? 'failed' : state.dirty ? 'dirty' : 'saved';
  let saveTexts = {
    '': '',
    saving: text.saving,
    failed: `${text.saveFailed} ${state.saveError}`,
    dirty: state.errors.length ? text.unsavedInvalid : text.unsaved,
    saved: text.saved,
  };
  let checkTexts = {
    unchecked: text.notChecked,
    checking: text.checking,
    checked: state.findings.length ? '' : text.noFindings,
    stale: text.checkStale,
    failed: `${text.checkFailed} ${state.checkError}`,
  };
  let statusTexts = {
    loading: text.loadingScene,
    empty: text.noScene,
    failed: state.loadError,
    ready: '',
  };
  return {
    statusText: statusTexts[state.phase] ?? '',
    saveState,
    saveText: saveTexts[saveState],
    checkText: ready ? checkTexts[state.checkState] ?? '' : '',
  };
}

/**
 * The timeline's tracks for a composition: the camera keys, each layer with keys, and each actor's cues; with a
 * marker at the rest frame. A key or cue is drawn `markFrames` long, so that a short one stays wide enough to choose
 * at any zoom.
 *
 * @param {any} doc
 * @param {'desktop' | 'portrait'} composition
 * @param {{ camera: string, rest: string, cueKinds: Record<string, string> }} text
 * @param {number} [markFrames]
 */
export function timelineOf(doc, composition, text, markFrames = MARK_FRAMES) {
  let length = Math.max(MARK_FRAMES, Math.round(markFrames));
  let mark = (id, atMs, label) => ({
    id,
    start: viewFrameOf(atMs),
    end: viewFrameOf(atMs) + length,
    label,
  });
  let { camera, restAtMs = 0 } = doc.compositions[composition];
  return {
    fps: TIMELINE_VIEW_FPS,
    duration: viewFrameOf(doc.durationMs),
    tracks: [
      {
        id: 'camera',
        type: 'video',
        label: text.camera,
        clips: camera.keys.map((key, index) => mark(`key:camera:${index}`, key.atMs, `${key.x}, ${key.y}, ${key.z}`)),
      },
      ...[...doc.layers, ...doc.actors].flatMap((item) => {
        let { keys } = placed(doc, composition, item);
        if (!keys?.length) return [];
        let kind = item.avatar ? 'actor' : 'layer';
        return [{
          id: kind === 'layer' ? `layer:${item.id}` : `motion:${item.id}`,
          type: 'effect',
          label: item.id,
          clips: keys.map((key, index) => mark(`key:${kind}:${item.id}:${index}`, key.atMs, item.id)),
        }];
      }),
      ...doc.actors.map((actor) => ({
        id: `actor:${actor.id}`,
        type: 'voice',
        label: actor.id,
        clips: (doc.cues ?? []).filter((cue) => cue.actor === actor.id).map((cue) => mark(`cue:${cue.id}`, cue.atMs, `${text.cueKinds[cue.kind]} ${cue.kind === 'line' ? cue.turn : JSON.stringify(cue.value)}`)),
      })),
      ...soundTimeline(doc, viewFrameOf),
    ],
    markers: [
      {
        frame: viewFrameOf(restAtMs),
        label: text.rest,
      },
    ],
  };
}

/**
 * How many frames a key or cue is drawn long at a zoom, for timelineOf.
 *
 * @param {number} pixelsPerFrame
 */
export function markFramesAt(pixelsPerFrame) {
  return Math.max(MARK_FRAMES, Math.ceil(MARK_MIN_PX / Math.max(pixelsPerFrame, 0.01)));
}

/**
 * The ruler's ticks in a window of the timeline: the finest step whose ticks stay apart, every tick a label that
 * stays apart from the next labelled one. `x` is in pixels from the window's left edge.
 *
 * @param {number} pixelsPerSecond
 * @param {number} fromPx the window's left edge, in pixels from the start
 * @param {number} widthPx
 * @param {number} durationMs
 */
export function rulerTicks(pixelsPerSecond, fromPx, widthPx, durationMs) {
  let step = RULER_STEPS.find((seconds) => seconds * pixelsPerSecond >= RULER_SPACING.tick) ?? RULER_STEPS.at(-1);
  let multiple = (seconds) => Math.abs(seconds / step - Math.round(seconds / step)) < 1e-6;
  let labelStep = RULER_STEPS.find((seconds) => seconds >= step && multiple(seconds) && seconds * pixelsPerSecond >= RULER_SPACING.label) ?? RULER_STEPS.at(-1);
  let every = Math.max(1, Math.round(labelStep / step));
  let first = Math.max(0, Math.floor(fromPx / pixelsPerSecond / step));
  let last = Math.min(Math.floor(durationMs / 1000 / step + 1e-9), Math.ceil((fromPx + widthPx) / pixelsPerSecond / step));
  let ticks = [];
  for (let index = first; index <= last; index += 1) {
    let seconds = Math.round(index * step * 1000) / 1000;
    ticks.push({
      seconds,
      x: seconds * pixelsPerSecond - fromPx,
      label: index % every === 0 ? formatSeconds(seconds) : '',
    });
  }
  return ticks;
}

/**
 * A ruler label: seconds under a minute ("4.5 s"), else minutes and seconds ("1:05").
 *
 * @param {number} seconds
 */
function formatSeconds(seconds) {
  if (seconds < 60) return `${Math.round(seconds * 100) / 100} s`;
  let whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/**
 * The scene layers tree: the scene and camera, the layers far to near, the actors and the atmosphere, each with its
 * preview visibility and, for layers, its depth order.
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
    ...effectTreeItems(doc, visibility, text),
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
        {
          id: 'add-rain',
          icon: 'rainy',
          label: text.addRain,
        },
        {
          id: 'add-hail',
          icon: 'weather_hail',
          label: text.addHail,
        },
        {
          id: 'add-wind',
          icon: 'air',
          label: text.addWind,
        },
        {
          id: 'add-lightning',
          icon: 'bolt',
          label: text.addLightning,
        },
        {
          id: 'add-grade',
          icon: 'contrast',
          label: text.addGrade,
        },
      ],
    },
    {
      ...group('parameters', text.groups.parameters, 'tune', (doc.parameters ?? []).map((parameter) => ({
        id: `parameter:${parameter.id}`,
        label: parameter.id,
        icon: 'tune',
      }))),
      actions: [
        {
          id: 'add-parameter',
          icon: 'add',
          label: text.addParameter,
        },
      ],
    },
    soundTreeGroup(doc, visibility, text),
  ];
}
