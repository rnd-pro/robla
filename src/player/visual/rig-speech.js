// Subtitles become a cartoon speech cloud that grows out of the avatar; with no narration clock to read, it follows
// the caption highlight on this poll.
export const SPEECH_POLL_MS = 90;
// Comic-style lines: a few words per balloon, broken at punctuation.
const PHRASE_WORDS = 4;
const PHRASE_CHARS = 26;
const PHRASE_END = /[,;:—–.!?…]["')\]]*$/;
const SENTENCE_END = /[.!?…]["')\]]*$/;

// Cartoon mouth: a stylised oval that follows the letters of the word being said.
// Each letter gives a [width, height] of the mouth (0..1 of its largest oval);
// vowels open wide, round or narrow, lip sounds close it, other consonants only
// part the lips. Vowels also last longer than consonants inside a word.
const MOUTH_REST = [0.6, 0.07];
const MOUTH_DEFAULT = [0.62, 0.22];
const MOUTH_SHAPES = new Map(Object.entries({
  а: [0.82, 1], я: [0.78, 0.9], о: [0.55, 0.85], ё: [0.55, 0.8], у: [0.38, 0.5], ю: [0.4, 0.55],
  э: [0.88, 0.6], е: [0.85, 0.55], и: [0.92, 0.28], ы: [0.8, 0.3], й: [0.8, 0.25],
  a: [0.82, 1], e: [0.85, 0.55], i: [0.92, 0.28], o: [0.55, 0.85], u: [0.38, 0.5], y: [0.8, 0.3],
  м: [0.62, 0.07], б: [0.62, 0.07], п: [0.62, 0.07], m: [0.62, 0.07], b: [0.62, 0.07], p: [0.62, 0.07],
  ф: [0.72, 0.16], в: [0.72, 0.16], f: [0.72, 0.16], v: [0.72, 0.16], w: [0.5, 0.3],
  ш: [0.45, 0.32], щ: [0.45, 0.32], ж: [0.45, 0.32], ч: [0.45, 0.3],
}));
const MOUTH_VOWELS = /[аяоёуюэеиыaeiouy]/u;
const MOUTH_LETTER_MS = 80;
// A pause shorter than this between two words keeps the last sound's shape.
const MOUTH_HOLD_MS = 160;
// The mouth leads the narration clock by this much (the sound reaches the ear later).
const MOUTH_LEAD_MS = 0;

// Beads of the spoken words: a ring buffer, each lives BEAD_LIFE_MS and runs round the orbit.
const BEAD_COUNT = 12;
const BEAD_LIFE_MS = 2600;
const BEAD_SPEED = 1.5; // rad/s
// A bead in the theme's ink, unless the character draws its own; it starts hidden.
const ROUND_BEAD = 'border-radius:50%;opacity:0;background:color-mix(in srgb, var(--robla-ink) 55%, transparent)';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/**
 * What the presenter says: the phrase in the cloud and its current word (from the narration clock, else the caption
 * highlight), the mouth shaped by the letter being said, and a bead for every word.
 *
 * @param {{ doc: Document, parts: import('./rig-character.js').PresenterCharacterParts,
 *   character: import('./rig-character.js').PresenterCharacter, radius: number, unit: number,
 *   media: { matches: boolean }, state: any, cloud: { setPhrase: Function, markWord: Function },
 *   visorDown: () => boolean }} rig `state` holds the rig's `speechNow` and `scale`
 * @param {{ captionsFromClock?: boolean }} options
 */
export function createRigSpeech({ doc, parts, character, radius, unit, media, state, cloud, visorDown }, { captionsFromClock = false }) {
  let { orbit, mouth, tongue } = parts;
  let speech = { key: '', lastPollAt: -1e9, lastActiveAt: -1e9 };
  let mouthState = { w: MOUTH_REST[0], h: MOUTH_REST[1], opacity: 0, word: null, msPerLetter: MOUTH_LETTER_MS, clockIndex: 0 };
  let beads = Array.from({ length: BEAD_COUNT }, () => {
    let el = doc.createElement('span');
    el.style.cssText = `position:absolute;left:0;top:0;${character.look.bead ?? ROUND_BEAD};will-change:transform`;
    orbit.appendChild(el);
    return { el, born: -1, angle: 0, size: 0 };
  });
  let beadNext = 0;
  let spawnBead = (letters, time) => {
    let bead = beads[beadNext];
    beadNext = (beadNext + 1) % beads.length;
    // Longer words, bigger beads; they all start at the bottom and run round.
    bead.born = time;
    bead.angle = Math.PI / 2;
    bead.size = Math.min(9, 2 + letters * 0.9);
  };

  let read = (time) => {
    let clock = state.speechNow;
    // A narration clock is read every frame, like the mouth; the poll only paces the fallback that follows the
    // caption highlight.
    if (!clock?.words?.length && time - speech.lastPollAt < SPEECH_POLL_MS) return;
    speech.lastPollAt = time;
    let nodes = captionsFromClock ? [] : [...doc.querySelectorAll('.chat-show-caption-word')];
    let texts = captionsFromClock
      ? (clock?.words ?? []).map((word) => word.text)
      : nodes.map((node) => node.textContent || '');
    let activeIndex = nodes.findIndex((node) => node.hasAttribute('active'));
    // The caption highlight only moves on the player's coarse time updates and
    // trails the voice; the narration clock (same words, read now) does not.
    if (clock && clock.playing && clock.advancing && clock.words && clock.words.length === texts.length) {
      let at = clock.positionMs + MOUTH_LEAD_MS;
      let index = -1;
      for (let k = 0; k < clock.words.length && clock.words[k].startMs <= at; k++) index = k;
      if (index >= 0 && at <= clock.words[index].endMs + MOUTH_HOLD_MS) activeIndex = index;
    }
    if (activeIndex < 0) return;
    speech.lastActiveAt = time;
    // Walk back to the sentence start, then cut it into short phrases and
    // take the one holding the active word.
    let sentence = activeIndex;
    while (sentence > 0 && !SENTENCE_END.test(texts[sentence - 1])) sentence -= 1;
    let start = sentence;
    let end = sentence;
    for (let index = sentence, count = 0, chars = 0, from = sentence; index < texts.length; index++) {
      count += 1;
      chars += texts[index].length + 1;
      let last = PHRASE_END.test(texts[index]) || count >= PHRASE_WORDS || chars >= PHRASE_CHARS
        || index === texts.length - 1;
      if (!last) continue;
      if (index >= activeIndex) {
        start = from;
        end = index;
        break;
      }
      from = index + 1;
      count = 0;
      chars = 0;
    }
    let key = `${start}:${end}:${texts.length}:${texts[start]}`;
    if (key !== speech.key) {
      speech.key = key;
      cloud.setPhrase(texts, start, end);
    }
    let current = mouthState.word;
    if (!current || current.index !== activeIndex || current.text !== texts[activeIndex]) {
      // The pace of the speech: how long the previous word took per letter.
      if (current && current.letters.length >= 3) {
        let spent = time - current.since;
        if (spent > 80 && spent < 1600) {
          mouthState.msPerLetter += (clamp(spent / current.letters.length, 45, 150) - mouthState.msPerLetter) * 0.5;
        }
      }
      let letters = [...(texts[activeIndex] || '').toLowerCase()].filter((ch) => /\p{L}/u.test(ch));
      mouthState.word = { index: activeIndex, text: texts[activeIndex], since: time, letters };
      spawnBead(letters.length, time);
    }
    cloud.markWord(activeIndex);
  };

  let lettersOf = (text) => [...String(text || '').toLowerCase()].filter((ch) => /\p{L}/u.test(ch));
  // The shape for the point `fraction` (0..1) of a word's letters, vowels weighing more.
  let shapeAt = (letters, fraction) => {
    let weights = letters.map((ch) => (MOUTH_VOWELS.test(ch) ? 1.6 : 0.8));
    let total = weights.reduce((sum, weight) => sum + weight, 0);
    let at = clamp(fraction, 0, 0.999) * total;
    let index = 0;
    while (index < weights.length - 1 && at >= weights[index]) { at -= weights[index]; index += 1; }
    return MOUTH_SHAPES.get(letters[index]) || MOUTH_DEFAULT;
  };
  let updateBeads = (time, dt) => {
    orbit.style.opacity = visorDown() && state.scale > 0.5 ? '1' : '0';
    let center = 27 * unit;
    let ring = 19.5 * unit;
    for (let bead of beads) {
      if (bead.born < 0) continue;
      let age = time - bead.born;
      if (age > BEAD_LIFE_MS) { bead.born = -1; bead.el.style.opacity = '0'; continue; }
      bead.angle += BEAD_SPEED * dt * (media.matches ? 0 : 1);
      let life = age / BEAD_LIFE_MS;
      let fade = life < 0.12 ? life / 0.12 : Math.min(1, (1 - life) / 0.4);
      let size = bead.size * unit * (0.7 + 0.3 * fade);
      bead.el.style.width = `${size}px`;
      bead.el.style.height = `${size}px`;
      bead.el.style.opacity = String(Math.max(0, fade));
      bead.el.style.transform = `translate(${center + Math.cos(bead.angle) * ring - size / 2}px, ${center + Math.sin(bead.angle) * ring - size / 2}px)`;
    }
  };
  // The mouth for this frame: the letter of the word being said (vowels last
  // longer), eased to its shape so one sound melts into the next.
  let updateMouth = (time, dt, talking) => {
    if (media.matches) {
      mouth.style.opacity = '0';
      return;
    }
    let target = MOUTH_REST;
    let speaking = talking;
    let clock = state.speechNow;
    if (clock && clock.words && clock.words.length) {
      // The narration clock gives the word and the point inside it every frame.
      let words = clock.words;
      let position = clock.positionMs + MOUTH_LEAD_MS;
      speaking = Boolean(clock.playing && clock.advancing);
      let index = clamp(mouthState.clockIndex, 0, words.length - 1);
      while (index > 0 && words[index].startMs > position) index -= 1;
      while (index < words.length - 1 && words[index + 1].startMs <= position) index += 1;
      mouthState.clockIndex = index;
      let word = words[index];
      let next = words[index + 1];
      let letters = lettersOf(word.text);
      let held = next ? Math.min(MOUTH_HOLD_MS, Math.max(0, next.startMs - word.endMs)) : 0;
      if (speaking && letters.length && position >= word.startMs && position <= word.endMs + held) {
        let span = Math.max(60, word.endMs - word.startMs);
        target = shapeAt(letters, (position - word.startMs) / span);
      }
    } else if (talking && mouthState.word && mouthState.word.letters.length
      && time - speech.lastActiveAt < SPEECH_POLL_MS * 2.2) {
      // No narration clock: estimate from the highlighted word and the pace so far.
      let word = mouthState.word;
      target = shapeAt(word.letters, (time - word.since) / (mouthState.msPerLetter * word.letters.length));
    }
    let ease = 1 - Math.exp(-dt / character.motion.mouthTauS);
    mouthState.w += (target[0] - mouthState.w) * ease;
    mouthState.h += (target[1] - mouthState.h) * ease;
    mouthState.opacity += ((speaking ? 1 : 0) - mouthState.opacity) * (1 - Math.exp(-dt / 0.12));
    let maxW = radius * character.look.mouth.width;
    let maxH = radius * character.look.mouth.height;
    mouth.style.opacity = String(mouthState.opacity < 0.02 ? 0 : mouthState.opacity);
    mouth.style.width = `${Math.max(3, mouthState.w * maxW)}px`;
    mouth.style.height = `${Math.max(2.5, mouthState.h * maxH)}px`;
    // The cartoon tongue belongs to the human face; a robot's mouth is just a lit slot.
    tongue.style.opacity = visorDown() ? '0' : String(Math.min(1, Math.max(0, (mouthState.h - 0.3) * 2.2)));
  };

  return {
    read,
    updateMouth,
    updateBeads,
    lastActiveAt: () => speech.lastActiveAt,
  };
}
