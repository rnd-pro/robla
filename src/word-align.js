// Matching of authored narration words to the words measured in a recording. Runs in browsers.

const PAIR_COST_PER_EDIT = 2;
const SKIP_NARRATION_COST = 3;
const SKIP_ALIGNED_COST = 1;

function normalizeWord(text, locale = 'ru') {
  return String(text || '').toLocaleLowerCase(locale).replace(/[^\p{L}\p{N}]/gu, '');
}

function editDistance(a, b) {
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    let row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      let substitution = previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
      row.push(Math.min(previous[j] + 1, row[j - 1] + 1, substitution));
    }
    previous = row;
  }
  return previous[b.length];
}


/**
 * @param {Array<{ text: string }>} narration
 * @param {Array<{ text: string, startMs: number, endMs: number }>} aligned
 * @param {string} [locale]
 * @returns {{ startMs: number[], paired: number, pairs: number[] }} `pairs[i]` is the aligned word
 *   heard for narration word `i`, or -1
 */
export function alignNarrationWords(narration, aligned, locale = 'ru') {
  let a = narration.map((word) => normalizeWord(word.text, locale));
  let b = aligned.map((word) => normalizeWord(word.text, locale));
  let n = a.length;
  let m = b.length;
  let width = m + 1;
  let cost = new Float64Array((n + 1) * width);
  let step = new Uint8Array((n + 1) * width);
  for (let i = 1; i <= n; i += 1) {
    cost[i * width] = i * SKIP_NARRATION_COST;
    step[i * width] = 1;
  }
  for (let j = 1; j <= m; j += 1) {
    cost[j] = j * SKIP_ALIGNED_COST;
    step[j] = 2;
  }
  for (let i = 1; i <= n; i += 1) {
    for (let j = 1; j <= m; j += 1) {
      let options = [
        [cost[(i - 1) * width + j] + SKIP_NARRATION_COST, 1],
        [cost[i * width + j - 1] + SKIP_ALIGNED_COST, 2],
      ];
      let pairable = a[i - 1] && b[j - 1];
      let distance = pairable ? editDistance(a[i - 1], b[j - 1]) : Infinity;
      let tolerance = Math.max(1, Math.floor(Math.max(a[i - 1].length, (b[j - 1] || '').length) / 3));
      if (distance <= tolerance) {
        options.push([cost[(i - 1) * width + j - 1] + distance * PAIR_COST_PER_EDIT, 0]);
      }
      let [best, kind] = options.reduce((min, option) => (option[0] < min[0] ? option : min));
      cost[i * width + j] = best;
      step[i * width + j] = kind;
    }
  }
  let pairOf = new Array(n).fill(-1);
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    let kind = step[i * width + j];
    if (i > 0 && j > 0 && kind === 0) {
      pairOf[i - 1] = j - 1;
      i -= 1;
      j -= 1;
    } else if (i > 0 && (j === 0 || kind === 1)) {
      i -= 1;
    } else {
      j -= 1;
    }
  }
  let paired = pairOf.filter((value) => value >= 0).length;
  let startMs = new Array(n).fill(0);
  let nextStart = aligned.length ? aligned[aligned.length - 1].endMs : 0;
  for (let k = n - 1; k >= 0; k -= 1) {
    if (pairOf[k] >= 0) nextStart = aligned[pairOf[k]].startMs;
    startMs[k] = nextStart;
  }
  return { startMs, paired, pairs: pairOf };
}

/**
 * Gives every authored word a span of the recording. Words the recognizer heard keep its times;
 * words it split, merged or misheard share the time of the words around them by length.
 * @param {string} text authored narration
 * @param {Array<{ text: string, startMs: number, endMs: number }>} heard measured words
 * @param {string} [locale]
 * @returns {{ words: Array<{ text: string, startMs: number, endMs: number }>, matched: number }}
 *   `matched` is the share of authored words the recognizer heard
 */
export function fitNarrationTimings(text, heard, locale = 'en') {
  let tokens = String(text).split(/\s+/u).filter(Boolean);
  let { pairs, paired } = alignNarrationWords(tokens.map((token) => ({ text: token })), heard, locale);
  if (!paired) return { words: [], matched: 0 };
  let words = tokens.map((token, index) => {
    let source = heard[pairs[index]];
    return { text: token, startMs: source?.startMs, endMs: source?.endMs };
  });
  for (let from = 0; from < tokens.length; from += 1) {
    if (pairs[from] >= 0) continue;
    let to = from;
    while (to < tokens.length && pairs[to] < 0) to += 1;
    let pool = heard.slice(from ? pairs[from - 1] + 1 : 0, to < tokens.length ? pairs[to] : heard.length);
    let first = from;
    let last = to;
    if (!pool.length) {
      if (from) first -= 1;
      else last += 1;
      pool = [words[from ? first : to]];
    }
    shareSpan(words.slice(first, last), pool[0].startMs, pool[pool.length - 1].endMs);
    from = to;
  }
  return { words, matched: paired / tokens.length };
}

function shareSpan(words, startMs, endMs) {
  let total = words.reduce((sum, word) => sum + word.text.length, 0);
  let used = 0;
  for (let word of words) {
    word.startMs = Math.round(startMs + (endMs - startMs) * used / total);
    used += word.text.length;
    word.endMs = Math.round(startMs + (endMs - startMs) * used / total);
  }
}
