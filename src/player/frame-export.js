import { createShowSoundscape } from './visual/soundscape.js';

// An export page runs in its own browser tab. Advance its animation callbacks
// explicitly so encoding or screenshot latency cannot advance the show.
export function createFrameExport(view) {
  let time = view.performance.now();
  let nextId = 0;
  const callbacks = new Map();
  const timers = new Map();

  Object.defineProperty(view.performance, 'now', { configurable: true, value: () => time });
  view.requestAnimationFrame = (callback) => {
    const id = ++nextId;
    callbacks.set(id, callback);
    return id;
  };
  view.cancelAnimationFrame = (id) => callbacks.delete(id);
  view.setTimeout = (callback, delay = 0, ...args) => {
    const id = ++nextId;
    timers.set(id, { at: time + Math.max(0, Number(delay) || 0), callback, args });
    return id;
  };
  view.clearTimeout = (id) => timers.delete(id);

  return {
    advance(ms) {
      if (!Number.isFinite(ms) || ms < 0) throw new RangeError('Frame delta must be non-negative');
      time += ms;
      for (const [id, timer] of [...timers].sort((a, b) => a[1].at - b[1].at)) {
        if (timer.at > time) break;
        if (timers.delete(id)) timer.callback(...timer.args);
      }
      for (const id of [...callbacks.keys()]) {
        const callback = callbacks.get(id);
        callbacks.delete(id);
        callback?.(time);
      }
    },
  };
}

export function createExportSpeechClock(timeline, now) {
  let origin = now();
  let position = 0;
  let playing = false;
  let rate = 1;

  return {
    position() {
      return Math.min(timeline.durationMs, position + (playing ? (now() - origin) * rate : 0));
    },
    speechSnapshot() {
      const positionMs = this.position();
      const turn = timeline.turns.find(({ startMs, durationMs }) => (
        positionMs >= startMs && positionMs < startMs + durationMs
      ));
      return turn ? { turnId: turn.id, words: turn.words ?? [], positionMs, playing } : null;
    },
    start(ms) {
      this.seek(ms);
      playing = true;
    },
    stop() {
      this.seek(this.position());
      playing = false;
    },
    seek(ms) {
      origin = now();
      position = ms;
    },
    setRate(value) {
      this.seek(this.position());
      rate = value;
    },
    destroy() {
      this.stop();
    },
  };
}

const SUSTAIN_HOLD_MS = 240;
const SOUND_RATE = 48000;

/**
 * A stand-in for the live soundscape during a frame export: it plays nothing and
 * logs every sound call with the export page's own clock, so that
 * `renderExportSounds` can render them offline against the same timeline.
 */
export function createSoundRecorder(now) {
  const events = [];
  let origin = null;
  const log = (method, args) => {
    if (method === 'setPlaying' && args[0] && origin === null) origin = now();
    if (origin !== null) events.push({ at: now() - origin, method, args });
  };
  return {
    events,
    setPlaying: (...args) => log('setPlaying', args),
    cue: (...args) => log('cue', args),
    sustain: (...args) => log('sustain', args),
    release: (...args) => log('release', args),
    dispose() {},
  };
}

function encodeWav(buffer) {
  const channels = buffer.numberOfChannels;
  const frames = buffer.length;
  const bytes = new DataView(new ArrayBuffer(44 + frames * channels * 2));
  const text = (offset, value) => [...value].forEach((char, i) => bytes.setUint8(offset + i, char.charCodeAt(0)));
  text(0, 'RIFF'); bytes.setUint32(4, 36 + frames * channels * 2, true); text(8, 'WAVEfmt ');
  bytes.setUint32(16, 16, true); bytes.setUint16(20, 1, true); bytes.setUint16(22, channels, true);
  bytes.setUint32(24, buffer.sampleRate, true); bytes.setUint32(28, buffer.sampleRate * channels * 2, true);
  bytes.setUint16(32, channels * 2, true); bytes.setUint16(34, 16, true); text(36, 'data');
  bytes.setUint32(40, frames * channels * 2, true);
  const data = [...Array(channels)].map((_, channel) => buffer.getChannelData(channel));
  let offset = 44;
  for (let frame = 0; frame < frames; frame++) {
    for (const channel of data) {
      bytes.setInt16(offset, Math.max(-1, Math.min(1, channel[frame])) * 0x7fff, true);
      offset += 2;
    }
  }
  return bytes.buffer;
}

/**
 * Renders the logged sound calls of an export with an OfflineAudioContext and
 * returns a base64 WAV that starts at the moment the tour started to play.
 */
export async function renderExportSounds(events, durationMs, soundOptions = {}) {
  const context = new OfflineAudioContext(2, Math.ceil(SOUND_RATE * durationMs / 1000), SOUND_RATE);
  const sound = createShowSoundscape({ volume: 1, ...soundOptions, music: false, createContext: () => context });
  // A sustained voice ends when its updates stop; the live timer is not part of the offline run.
  const timed = [...events];
  const lastUpdate = new Map();
  for (const event of events) if (event.method === 'sustain') lastUpdate.set(event.args[0], event);
  for (const [kind, event] of lastUpdate) timed.push({ at: event.at + SUSTAIN_HOLD_MS, method: 'release', args: [kind, { robot: kind === 'drag' }] });
  let previous = new Map();
  for (const event of events) {
    if (event.method !== 'sustain') continue;
    const before = previous.get(event.args[0]);
    if (before && event.at - before.at > SUSTAIN_HOLD_MS) {
      timed.push({ at: before.at + SUSTAIN_HOLD_MS, method: 'release', args: [event.args[0], { robot: event.args[0] === 'drag' }] });
    }
    previous.set(event.args[0], event);
  }
  timed.sort((a, b) => a.at - b.at);
  const quantum = 128 / SOUND_RATE;
  const slots = new Map();
  for (const event of timed) {
    const second = Math.max(quantum, Math.round(event.at / 1000 / quantum) * quantum);
    if (second >= durationMs / 1000) continue;
    if (!slots.has(second)) slots.set(second, []);
    slots.get(second).push(event);
  }
  for (const [second, group] of [...slots].sort((a, b) => a[0] - b[0])) {
    context.suspend(second).then(() => {
      for (const { method, args } of group) sound[method](...args);
      context.resume();
    });
  }
  const rendered = await context.startRendering();
  sound.dispose();
  const bytes = new Uint8Array(encodeWav(rendered));
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
