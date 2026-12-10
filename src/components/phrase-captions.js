// An avatar has no speech cloud: the page shows the phrase it is saying, with the current word marked. A
// phrase is a sentence, split into even parts of at most PHRASE_WORDS words; it stays up through the pauses
// between its words.
const PHRASE_WORDS = 10;
/** Offsets from an even cut, in the order they are tried, to cut at a comma instead. */
const COMMA_SHIFTS = [0, 1, -1, 2, -2, 3];

let phrases = new WeakMap();

let phrasesOf = (words) => {
  if (phrases.has(words)) return phrases.get(words);
  let list = [];
  let start = 0;
  words.forEach((word, index) => {
    if (!/[.!?]$/u.test(word.text) && index < words.length - 1) return;
    let count = index - start + 1;
    let size = Math.ceil(count / Math.ceil(count / PHRASE_WORDS));
    let from = start;
    while (index - from + 1 > PHRASE_WORDS) {
      let even = from + size - 1;
      let comma = COMMA_SHIFTS.map((shift) => even + shift)
        .find((at) => at > from && at < index && at - from + 1 <= PHRASE_WORDS
          && words[at].text.endsWith(','));
      let cut = comma ?? even;
      list.push([from, cut]);
      from = cut + 1;
    }
    list.push([from, index]);
    start = index + 1;
  });
  phrases.set(words, list);
  return list;
};

let phraseOf = (words, index) => {
  let [start, end] = phrasesOf(words).find(([, last]) => index <= last);
  return words.slice(start, end + 1)
    .map((word, offset) => ({ text: word.text, current: start + offset === index }));
};

/**
 * @param {Object} options
 * @param {HTMLElement[]} options.boxes Every caption box of the page.
 * @param {(turnId: string) => HTMLElement | null | undefined} options.boxOf
 *   The box a turn's line shows in; none when it shows nowhere (the robot speaks in its own cloud).
 * @param {() => any} options.getSpeechClock
 * @returns {() => void}
 *   Updates the captions to the current word: a `.caption-line` of `.caption-word` spans, the current one with
 *   `data-current`.
 */
export function createPhraseCaptions({ boxes, boxOf, getSpeechClock }) {
  let shown = '';
  return () => {
    let clock = getSpeechClock();
    let box = clock ? boxOf(clock.turnId) : null;
    let words = box ? clock.words : [];
    let index = clock?.playing ? words.findLastIndex((word) => word.startMs <= clock.positionMs) : -1;
    let key = index < 0 ? '' : `${clock.turnId}:${index}`;
    if (key === shown) return;
    shown = key;
    for (let each of boxes) each.replaceChildren();
    if (index < 0) return;
    let line = document.createElement('span');
    line.className = 'caption-line';
    for (let word of phraseOf(words, index)) {
      let span = document.createElement('span');
      span.className = 'caption-word';
      span.textContent = word.text;
      span.toggleAttribute('data-current', word.current);
      line.append(span, ' ');
    }
    box.append(line);
  };
}
