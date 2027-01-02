/**
 * A narration element that speaks chosen lines with the browser voice (`speechSynthesis`) as they play, and plays
 * the others from their recordings. It has the part of the media element interface `createMediaClock` uses, so one
 * clock runs a tour that mixes live and pre-recorded voice. Browser APIs only; no Node imports.
 *
 * The browser gives no playback clock for speech: a live line's position is its last known word start (from
 * `boundary` events) plus wall time since, held until speech starts and capped at the line's measured duration.
 * Resuming or seeking speaks the line again from the word at that position. A line the browser does not start
 * within `START_TIMEOUT_MS` (no voice installed, speech blocked) plays its recording instead; without one, its
 * duration passes in silence.
 */

const START_TIMEOUT_MS = 2500;

/**
 * @param {{
 *   audio: any,
 *   lines: Map<string, {
 *     words: { text: string, startMs: number, endMs: number }[], durationMs: number,
 *     lang?: string, voice?: string, pitch?: number, recording?: string | null
 *   }>,
 *   synth?: any,
 *   createUtterance?: (text: string) => any,
 *   now?: () => number,
 *   setTimer?: (run: () => void, ms: number) => any,
 *   clearTimer?: (timer: any) => void,
 *   onStandIn?: (reason: 'timeout' | 'blocked' | 'muted' | 'unavailable') => void,
 * }} options `audio` plays recorded sources; `lines` maps the sources to speak live to their words. `onStandIn` says why
 *   a live line runs on its estimate instead of the voice: no voice starts within the timeout, speech is blocked, the
 *   line is muted (`setSilent`), or there is no speech synthesis at all.
 */
export function createLiveVoiceAudio({
  audio,
  lines,
  synth = globalThis.speechSynthesis,
  createUtterance = (text) => new globalThis.SpeechSynthesisUtterance(text),
  now = () => globalThis.performance.now(),
  setTimer = (run, ms) => globalThis.setTimeout(run, ms),
  clearTimer = (timer) => globalThis.clearTimeout(timer),
  onStandIn = () => {},
}) {
  const listeners = { ended: new Set(), error: new Set() };
  let source = '';
  /** The line being spoken live; null while the element plays a recording. */
  let line = null;
  let rate = 1;
  let recordedOnly = false;
  let speaking = false;
  let started = false;
  let ended = false;
  let anchorMs = 0;
  let anchorAt = 0;
  let utterance = null;
  let timer = null;
  let silent = false;

  const emit = (type) => { for (const listener of listeners[type]) listener(); };
  const forward = Object.fromEntries(Object.keys(listeners).map((type) => [type, () => { if (!line) emit(type); }]));
  for (const type of Object.keys(listeners)) audio.addEventListener(type, forward[type]);

  const elapsed = () => anchorMs + Math.max(0, now() - anchorAt) * rate;
  const position = () => (speaking && started ? Math.min(line.durationMs, elapsed()) : anchorMs);

  const silence = () => {
    if (timer !== null) clearTimer(timer);
    timer = null;
    const spoken = utterance;
    utterance = null;
    if (spoken) synth.cancel();
  };

  const finish = () => {
    silence();
    speaking = false;
    ended = true;
    anchorMs = line.durationMs;
    emit('ended');
  };

  /** Plays the current line without the browser voice. */
  const standIn = (reason) => {
    silence();
    onStandIn(reason);
    if (line.recording) {
      const at = anchorMs;
      const url = line.recording;
      line = null;
      speaking = false;
      audio.src = url;
      audio.playbackRate = rate;
      audio.currentTime = at / 1000;
      return audio.play();
    }
    started = true;
    anchorAt = now();
    timer = setTimer(finish, Math.max(0, line.durationMs - anchorMs) / rate);
    return Promise.resolve();
  };

  /** Points the element at a source: a live line is spoken, any other plays from the media element. */
  const load = (value) => {
    silence();
    audio.pause();
    source = value;
    const spoken = lines.get(value) ?? null;
    line = spoken && !(recordedOnly && spoken.recording) ? spoken : null;
    speaking = false;
    started = false;
    ended = false;
    anchorMs = 0;
    if (!line) audio.src = spoken ? spoken.recording : value;
  };

  const speak = () => {
    silence();
    speaking = true;
    started = false;
    ended = false;
    const from = Math.max(0, line.words.findIndex((word) => word.endMs > anchorMs));
    const words = line.words.slice(from);
    const offsets = [];
    let text = '';
    for (const word of words) {
      offsets.push(text.length ? text.length + 1 : 0);
      text += text ? ` ${word.text}` : word.text;
    }
    if (silent || !synth || !text) return standIn(silent ? 'muted' : 'unavailable');
    const next = createUtterance(text);
    next.rate = rate;
    if (line.pitch !== undefined) next.pitch = line.pitch;
    if (line.lang) next.lang = line.lang;
    const voice = line.voice ? synth.getVoices?.().find((item) => item.name === line.voice) : null;
    if (voice) next.voice = voice;
    const begin = () => {
      if (utterance !== next || started) return;
      if (timer !== null) clearTimer(timer);
      timer = null;
      started = true;
      anchorMs = words[0].startMs;
      anchorAt = now();
    };
    next.onstart = begin;
    next.onboundary = (event) => {
      if (utterance !== next || (event.name && event.name !== 'word')) return;
      begin();
      const index = offsets.findLastIndex((offset) => offset <= (Number(event.charIndex) || 0));
      if (index < 0) return;
      anchorMs = words[index].startMs;
      anchorAt = now();
    };
    next.onend = () => {
      if (utterance !== next) return;
      utterance = null;
      finish();
    };
    next.onerror = () => {
      if (utterance !== next) return;
      anchorMs = position();
      standIn('blocked');
    };
    utterance = next;
    timer = setTimer(() => standIn('timeout'), START_TIMEOUT_MS);
    synth.speak(next);
    return Promise.resolve();
  };

  return {
    get src() { return source; },
    set src(value) { load(value); },
    get currentTime() { return line ? position() / 1000 : audio.currentTime; },
    set currentTime(seconds) {
      if (!line) {
        audio.currentTime = seconds;
        return;
      }
      anchorMs = Math.max(0, Math.min(line.durationMs, seconds * 1000));
      ended = false;
      if (speaking) speak();
    },
    get playbackRate() { return rate; },
    set playbackRate(value) {
      if (line && speaking) {
        anchorMs = position();
        anchorAt = now();
      }
      rate = value;
      audio.playbackRate = value;
    },
    /** Silent stand-ins advance the clock but have no voice for the mixer to follow. */
    get audible() {
      if (line) return Boolean(utterance && speaking && started);
      return !audio.paused && !audio.ended;
    },
    /** Extra time for facial motion only. Scene cues remain capped at the planned end. */
    get overrunMs() {
      return line && this.audible ? Math.max(0, elapsed() - line.durationMs) : 0;
    },
    get paused() { return line ? !speaking : audio.paused; },
    get seeking() { return line ? false : audio.seeking; },
    get ended() { return line ? ended : audio.ended; },
    get readyState() { return line ? (started ? 4 : 2) : audio.readyState; },
    get error() { return line ? null : audio.error; },
    play() {
      return line ? speak() : audio.play();
    },
    pause() {
      if (!line) {
        audio.pause();
        return;
      }
      anchorMs = position();
      speaking = false;
      silence();
    },
    /** While on, a live line is spoken as a stand-in (reason 'muted'); its position is kept. */
    setSilent(on) {
      silent = on === true;
      if (!line || !speaking) return;
      anchorMs = position();
      anchorAt = now();
      speak();
    },
    /** Stops the line and removes the listeners this element added. Speech it started is cancelled. */
    dispose() {
      silence();
      speaking = false;
      for (const type of Object.keys(listeners)) {
        audio.removeEventListener(type, forward[type]);
        listeners[type].clear();
      }
    },
    addEventListener(type, listener) { listeners[type]?.add(listener); },
    removeEventListener(type, listener) { listeners[type]?.delete(listener); },
    /** While on, a line that has a recording plays it (a tab capture cannot hear the browser voice). */
    useRecordings(on) {
      recordedOnly = on === true;
      if (!lines.has(source)) return;
      const at = line ? position() : audio.currentTime * 1000;
      load(source);
      if (line) anchorMs = at;
      else audio.currentTime = at / 1000;
    },
  };
}
