import { createAvatarBridge } from '../../player/avatar-bridge.js';
import { createMediaClock } from '../../player/clock.js';
import { editor, editorContext } from './editor-session.js';

// The live avatar performs: it takes an emotion (a mood of its own, `AVATAR_MOODS` and the avatar's `moods`) and speaks
// a phrase (phrases.list: its own recorded lines or the base phrases) through the tour runtime, a media clock on the
// recorded clip and the avatar bridge, so it moves as it would in a tour. The person's buttons (perform panel) and an
// agent's tools (`robla_ui_avatar_mood`, `robla_ui_avatar_speak`) both act here.

const LIVE_WAIT_MS = 8000;
const LIVE_POLL_MS = 50;

/** The phrase in progress: its clock, bridge and frame loop, until it ends or another starts. */
let speech = null;

function liveAvatar() {
  let element = editor.liveElement;
  return element?.isConnected && element.adapter ? element : null;
}

/** The viewport in live mode with the packed rig loaded: its `<robla-avatar>`. */
async function showLive() {
  let session = editor.active;
  if (!session?.state.hasRig) throw new Error('no packed rig (out/avatar.json) in this folder: pack the character first');
  if (session.state.mode !== 'live') session.set({
    mode: 'live',
  });
  let started = performance.now();
  while (!liveAvatar() || editor.liveElement.hidden) {
    if (performance.now() - started > LIVE_WAIT_MS) throw new Error('the live avatar is not shown: open the viewport panel (the rig workspace has one)');
    await new Promise((resolve) => setTimeout(resolve, LIVE_POLL_MS));
  }
  return liveAvatar();
}

/** The emotions the live avatar can take: the engine's moods and its own. */
export function avatarMoods() {
  return liveAvatar()?.adapter.states() ?? [];
}

/**
 * @param {string} mood
 */
export async function playMood(mood) {
  let element = await showLive();
  let moods = element.adapter.states();
  if (!moods.includes(mood)) throw new Error(`no mood ${mood}; the avatar has ${moods.join(', ')}`);
  element.setAttribute('mood', mood);
  if (speech) speech.mood = mood;
  editorContext.pub('performMood', mood);
  return {
    mood,
    moods,
  };
}

/** The phrases of the folder in front (phrases.list), read each time so a recorded line added meanwhile shows. */
export async function listPhrases() {
  let session = editor.active;
  if (!session) return {
    voice: '',
    model: '',
    phrases: [],
  };
  return session.client.call('phrases.list');
}

/**
 * @param {{ audio: { root: string, path: string } }} phrase
 */
function clipUrl({ audio }) {
  return audio.root === 'robla' ? `/robla/${audio.path}` : `${editor.active.base}character/${audio.path}`;
}

/**
 * The clip loaded far enough to know its length.
 *
 * @param {string} url
 * @returns {Promise<HTMLAudioElement>}
 */
function loadClip(url) {
  let audio = new Audio();
  audio.preload = 'auto';
  return new Promise((resolve, reject) => {
    audio.addEventListener('loadedmetadata', () => resolve(audio), { once: true });
    audio.addEventListener('error', () => reject(new Error(`the clip ${url} could not be loaded`)), { once: true });
    audio.src = url;
  });
}

export function stopSpeaking() {
  if (!speech) return;
  let { clock, bridge, frame, element } = speech;
  speech = null;
  cancelAnimationFrame(frame);
  clock.destroy?.();
  bridge.dispose();
  element.adapter?.setSpeechClock(null);
  element.adapter?.setState(element.getAttribute('mood') || 'idle');
  editorContext.pub('performSpeaking', '');
}

/**
 * A clock that runs the phrase's word times by wall time, for when the browser refuses to play the clip (a page
 * nobody has clicked yet): the mouth moves without sound.
 *
 * @param {{ id: string, startMs: number, durationMs: number, words: any[] }} turn
 */
function silentClock(turn) {
  let started = performance.now();
  let ended = null;
  let position = () => Math.min(turn.durationMs, performance.now() - started);
  return {
    position,
    speechSnapshot: () => ({
      turnId: turn.id,
      words: turn.words,
      positionMs: position(),
      playing: position() < turn.durationMs,
    }),
    onEnded(callback) {
      ended = callback;
    },
    tick() {
      if (position() >= turn.durationMs) ended?.();
    },
    destroy() {
      ended = null;
    },
  };
}

/**
 * Speak a phrase of the folder in front with the live avatar: its recorded clip and aligned words drive the mouth, as
 * in a tour. Resolves when it starts, with whether it is heard (false when the browser refused to play the clip and
 * the words run silently by wall time).
 *
 * @param {string} id
 * @param {{ mood?: string }} [options] the emotion to speak with; the current one otherwise
 */
export async function speakPhrase(id, { mood } = {}) {
  let { phrases } = await listPhrases();
  let phrase = phrases.find((entry) => entry.id === id);
  if (!phrase) throw new Error(`no phrase ${id}; phrases.list names them`);
  if (mood) await playMood(mood);
  let element = await showLive();
  stopSpeaking();
  let audio = await loadClip(clipUrl(phrase));
  let clipMs = Number.isFinite(audio.duration) ? audio.duration * 1000 : phrase.durationMs;
  // Estimated word times (a line without alignment) are stretched over the clip they narrate.
  let stretch = phrase.estimated && phrase.durationMs ? clipMs / phrase.durationMs : 1;
  let turn = {
    id: phrase.id,
    startMs: 0,
    durationMs: phrase.estimated ? clipMs : phrase.durationMs,
    words: phrase.words.map((word) => ({
      ...word,
      startMs: word.startMs * stretch,
      endMs: word.endMs * stretch,
    })),
  };
  let current = {
    element,
    mood: element.getAttribute('mood') || 'idle',
    heard: true,
    frame: 0,
    clock: null,
    bridge: null,
  };
  let refuse = null;
  let blocked = new Promise((resolve) => {
    refuse = resolve;
  });
  current.clock = createMediaClock({
    timeline: {
      turns: [turn],
      durationMs: turn.durationMs,
    },
    sources: {
      [turn.id]: audio.src,
    },
    createAudio: () => audio,
    onBlocked: () => refuse(true),
  });
  current.bridge = createAvatarBridge({
    adapter: element.adapter,
    speechClock: () => current.clock.speechSnapshot(),
    moodOf: () => (current.mood === 'idle' ? null : current.mood),
  });
  speech = current;
  let end = () => {
    if (speech === current) stopSpeaking();
  };
  current.clock.onEnded(end);
  let loop = () => {
    if (speech !== current) return;
    current.clock.tick?.();
    current.bridge.time(current.clock.position());
    current.frame = requestAnimationFrame(loop);
  };
  current.clock.start(0);
  current.bridge.state(true);
  editorContext.pub('performSpeaking', phrase.id);
  loop();
  // A refusal comes back from play() at once; a clip that plays gives none.
  let refused = await Promise.race([
    blocked,
    new Promise((resolve) => setTimeout(() => resolve(false), 250)),
  ]);
  if (refused && speech === current) {
    current.clock.destroy();
    current.clock = silentClock(turn);
    current.clock.onEnded(end);
    current.heard = false;
    current.bridge.state(true);
  }
  return {
    id: phrase.id,
    text: phrase.text,
    durationMs: Math.round(turn.durationMs),
    visemes: phrase.visemes,
    mood: current.mood,
    heard: current.heard,
  };
}

/** The agent tools of the performance, beside the interface tools (editor-ui-tools.js). */
export function createPerformTools() {
  return [
    {
      name: 'robla_ui_avatar_mood',
      description: 'Show an emotion on the live avatar in the viewport (it switches to live mode): one of its moods, the engine\'s idle, listening, speaking, happy, hint and wrong and any the avatar adds. Returns the mood and the moods it has. robla_base_report tells which base emotions the rig really shows; take a screenshot (robla_ui_capture, target viewport) to see it.',
      inputSchema: {
        type: 'object',
        properties: {
          mood: {
            type: 'string',
            description: 'A mood of the avatar, such as happy, hint or wrong',
          },
        },
        required: ['mood'],
      },
      execute: ({ mood }) => playMood(mood),
    },
    {
      name: 'robla_ui_avatar_speak',
      description: 'The live avatar speaks a phrase (robla_phrases_list: the character\'s own recorded lines, else the base phrases) with its recorded clip and aligned word times, as in a tour; optionally with an emotion. Resolves when it starts, with the phrase, its length, the base visemes it covers and heard: false when the browser refused to play sound (the mouth then follows the words silently). Speaking again stops the phrase in progress; stop: true only stops it.',
      inputSchema: {
        type: 'object',
        properties: {
          phrase: {
            type: 'string',
            description: 'A phrase id from robla_phrases_list',
          },
          mood: {
            type: 'string',
            description: 'An emotion to speak with (robla_ui_avatar_mood lists them)',
          },
          stop: {
            type: 'boolean',
            description: 'Stop the phrase in progress instead',
          },
        },
      },
      execute: ({ phrase, mood, stop }) => {
        if (stop) {
          stopSpeaking();
          return {
            stopped: true,
          };
        }
        if (!phrase) throw new Error('name a phrase, or stop: true');
        return speakPhrase(phrase, {
          mood,
        });
      },
    },
  ];
}
