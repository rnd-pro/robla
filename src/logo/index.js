/**
 * `robla/logo`: the dynamic robla logo (browser only: it measures letters on a canvas).
 *   createRoblaLogo(host, options)       mounts the logo into `host`, plays the intro, returns a controller
 *   randomRoblaLogoDesign(options)       picks one font per letter
 *   buildRoblaLogo(design, options)      lays a design out and returns { viewBox, svg }
 *   ROBLA_LOGO_VIEWBOX                   the fixed outer box every design fits in
 *
 * The mark is the presenter robot (dark disc with a play sign, glass ring and two connectors). The word
 * "robla" is set letter by letter from an open font pool shipped as outlines (glyphs.js). Weight
 * alternates light/bold from the second letter; the air between two letters follows the white inside
 * their fonts (their counters) and the shape of their facing sides; letters never touch each other or
 * the mark; the word is scaled into a fixed slot, so the outer box never changes.
 */
import GLYPHS from './glyphs.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const WORD = 'robla';
const DISC = 64;
const X_HEIGHT = DISC * 0.4;
const UNIT = X_HEIGHT / GLYPHS.xHeight;
const CONNECTOR_EDGE = 40;
const CENTER_Y = -32;
const WORD_LIFT = 3;
const SAMPLE = 5;
const RASTER_TOP = 2.2 * X_HEIGHT;
const SIDE_DEPTH = X_HEIGHT * 0.2;
const MARK_DEPTH = X_HEIGHT * 0.5;
const LETTER_CLEAR = X_HEIGHT * 0.07;
const MARK_CLEAR = X_HEIGHT * 0.25;
const BOX_WIDTH = 244;
const SLOT_RIGHT = BOX_WIDTH - 42 - 4;
const MAX_WORD_HEIGHT = DISC * 0.86;
const SPIN_START = 520;
const SPIN_STEP = 190;
const SETTLE = 180;
const CONNECTOR_TURNS = 2;

export const ROBLA_LOGO_VIEWBOX = `-42 -74 ${BOX_WIDTH} 84`;

const FACES = GLYPHS.fonts.map((face, id) => ({ ...face, id }));
const LIGHT = FACES.filter((face) => face.cat !== 'heavy' && face.weight === 400);
const STRONG = FACES.filter((face) => face.cat === 'heavy' || face.weight === 700);

const DEFAULTS = {
  mode: 'free', // free: every letter its own font; pair: one light and one bold font; one: one family
  tilt: 7, // degrees: how far a bold letter may lean (light letters lean about a third of it)
  jitter: 10, // % of the x-height a bold letter may rise or drop
  air: 60, // % of the fonts' counter kept between two letters
  gap: 30, // % of the x-height between the mark and the word
  intro: true,
  random: Math.random,
};

const pickFrom = (list, random, notName = null) => {
  let pool = list.filter((face) => face.name !== notName);
  return pool[Math.floor(random() * pool.length)];
};
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const fixed = (value, digits = 2) => Number(value.toFixed(digits));

export function randomRoblaLogoDesign(options = {}) {
  let { mode, random } = { ...DEFAULTS, ...options };
  let light = pickFrom(LIGHT, random);
  let bold = pickFrom(STRONG, random, light.name);
  let lightBold = FACES.find((face) => face.name === light.name && face.weight === 700) || light;
  let letters = [];
  for (let index = 0; index < WORD.length; index++) {
    let strong = index % 2 === 1;
    let previous = letters.length ? letters[letters.length - 1].face.name : null;
    let face;
    if (mode === 'pair') face = strong ? bold : light;
    else if (mode === 'one') face = strong ? lightBold : light;
    else face = pickFrom(strong ? STRONG : LIGHT, random, previous);
    letters.push({ char: WORD[index], face, strong, lean: random() * 2 - 1, lift: random() * 2 - 1 });
  }
  return { letters };
}

const outlines = new Map();
const outlineOf = (face, char) => {
  let key = `${face.id}${char}`;
  if (!outlines.has(key)) outlines.set(key, new Path2D(face.glyphs[char].d));
  return outlines.get(key);
};

// One placed letter rasterised in a shared row frame: side depths across the x-height band set the
// air, side depths across the full height keep letters from touching.
function measureLetter(doc, letter, tilt, jitter) {
  let glyph = letter.face.glyphs[letter.char];
  let amount = letter.strong ? 1 : 0.35;
  let angle = letter.lean * tilt * amount;
  let lift = letter.lift * jitter / 100 * amount;
  let inkWidth = (glyph.x1 - glyph.x0) * UNIT;
  let pad = Math.ceil(X_HEIGHT * 1.2 * SAMPLE);
  let width = Math.ceil(inkWidth * SAMPLE) + pad * 2;
  let height = Math.ceil((RASTER_TOP + X_HEIGHT * 0.8) * SAMPLE);
  let canvas = doc.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  let ctx = canvas.getContext('2d', { willReadFrequently: true });
  let originX = pad - glyph.x0 * UNIT * SAMPLE;
  let baseline = RASTER_TOP * SAMPLE - lift * X_HEIGHT * SAMPLE;
  let pivotX = pad + inkWidth / 2 * SAMPLE;
  let pivotY = baseline - X_HEIGHT / 2 * SAMPLE;
  ctx.translate(pivotX, pivotY);
  ctx.rotate(angle * Math.PI / 180);
  ctx.translate(-pivotX, -pivotY);
  ctx.translate(originX, baseline);
  ctx.scale(UNIT * SAMPLE, UNIT * SAMPLE);
  ctx.fill(outlineOf(letter.face, letter.char));

  let pixels = ctx.getImageData(0, 0, width, height).data;
  let rowLeft = [];
  let rowRight = [];
  let minX = width;
  let maxX = -1;
  for (let y = 0; y < height; y++) {
    let left = -1;
    let right = -1;
    for (let x = 0; x < width; x++) {
      if (pixels[(y * width + x) * 4 + 3] > 60) {
        if (left < 0) left = x;
        right = x;
      }
    }
    rowLeft.push(left);
    rowRight.push(right);
    if (left >= 0) {
      minX = Math.min(minX, left);
      maxX = Math.max(maxX, right);
    }
  }
  let fullLeft = [];
  let fullRight = [];
  let bandLeft = [];
  let bandRight = [];
  let bandFrom = Math.round((RASTER_TOP - X_HEIGHT) * SAMPLE);
  let bandTo = Math.round(RASTER_TOP * SAMPLE);
  for (let y = 0; y < height; y++) {
    let empty = rowLeft[y] < 0;
    fullLeft.push(empty ? Infinity : (rowLeft[y] - minX) / SAMPLE);
    fullRight.push(empty ? Infinity : (maxX - rowRight[y]) / SAMPLE);
    if (y >= bandFrom && y < bandTo && (y - bandFrom) % 2 === 0) {
      bandLeft.push(fullLeft[y]);
      bandRight.push(fullRight[y]);
    }
  }
  let firstRow = rowLeft.findIndex((value) => value >= 0);
  let lastRow = height - 1 - [...rowLeft].reverse().findIndex((value) => value >= 0);
  return {
    letter, glyph, angle, lift, inkWidth,
    offset: (minX - originX) / SAMPLE,
    width: (maxX - minX) / SAMPLE,
    top: firstRow / SAMPLE - RASTER_TOP,
    bottom: (lastRow + 1) / SAMPLE - RASTER_TOP,
    bandLeft, bandRight, fullLeft, fullRight,
  };
}

// Mean white between two facing sides, each side's depth counted only up to `limit`.
const sideWhite = (right, left, limit) => {
  let sum = 0;
  for (let i = 0; i < right.length; i++) sum += Math.min(right[i], limit) + Math.min(left[i], limit);
  return sum / right.length;
};

// Distance the two ink boxes need so the outlines nowhere come closer than `clear`.
const clearance = (right, left, clear) => {
  let need = -Infinity;
  let band = Math.ceil(clear * SAMPLE);
  for (let y = 0; y < right.length; y++) {
    if (right[y] === Infinity) continue;
    for (let k = -band; k <= band; k++) {
      let other = left[y + k];
      if (other === undefined || other === Infinity) continue;
      let dy = k / SAMPLE;
      need = Math.max(need, Math.sqrt(Math.max(0, clear * clear - dy * dy)) - right[y] - other);
    }
  }
  return need;
};

// Depth of the mark's right side (disc and connector) from the connector edge, per raster row.
const markSide = (baseline, rows, step, from) => Array.from({ length: rows }, (_, i) => {
  let dy = Math.abs(baseline - RASTER_TOP + (from + i * step + 0.5) / SAMPLE - CENTER_Y);
  if (dy <= 9) return 0;
  return dy < 32 ? CONNECTOR_EDGE - Math.sqrt(1024 - dy * dy) : Infinity;
});

const letterPath = (glyph, x, y, angle, inkWidth, scale = 1) => {
  let pivotX = glyph.x0 * UNIT + inkWidth / 2;
  let rotate = angle ? ` rotate(${fixed(angle, 1)} ${fixed(pivotX)} ${fixed(-X_HEIGHT / 2)})` : '';
  return `<path d="${glyph.d}" fill="var(--robla-logo-ink, #16181a)" transform="translate(${fixed(x)} ${fixed(y)})${rotate} scale(${fixed(UNIT * scale, 5)})"/>`;
};

const PLAY_SHAPES = [[-4, -7, 0, -4.67, 0, 4.67, -4, 7], [0, -4.67, 8, 0, 8, 0, 0, 4.67]];
const PAUSE_SHAPES = [[-7, -7, -2, -7, -2, 7, -7, 7], [2, -7, 7, -7, 7, 7, 2, 7]];

const playbackIcon = (pause) => {
  return PLAY_SHAPES.map((shape, index) => {
    let points = shape.map((value, coordinate) => fixed(value + (PAUSE_SHAPES[index][coordinate] - value) * pause));
    return `<polygon points="${points.join(' ')}" fill="var(--robla-logo-paper, #fff)" stroke="var(--robla-logo-paper, #fff)" stroke-width="1" stroke-linejoin="round"/>`;
  }).join('');
};

const markSvg = (id, angle = 0, pause = 0) => {
  let turn = angle ? ` rotate(${fixed(angle)})` : '';
  return `<defs><g id="${id}-port"><rect x="-40" y="-10" width="12" height="20" rx="6" fill="var(--robla-logo-paper, #fff)"/>`
    + `<rect x="-37" y="-7" width="6" height="14" rx="3" fill="var(--robla-logo-ink, #16181a)"/></g></defs>`
    + `<g transform="translate(0 ${CENTER_Y})"><circle r="33" fill="none" stroke="var(--robla-logo-ink, #16181a)" stroke-width="4"/>`
    + `<circle r="29" fill="none" stroke="var(--robla-logo-paper, #fff)" stroke-opacity=".66" stroke-width="4"/><circle r="27" fill="var(--robla-logo-ink, #22251f)"/>`
    + playbackIcon(pause)
    + `<g${turn ? ` transform="${turn.trim()}"` : ''}><use href="#${id}-port"/><use href="#${id}-port" transform="scale(-1 1)"/></g></g>`;
};

let nextId = 0;

/**
 * Lays a design out. Returns the fixed viewBox, the SVG body (mark and word) and what the intro needs.
 * `doc` is the document whose canvas measures the letters.
 */
export function buildRoblaLogo(design, options = {}, doc = globalThis.document) {
  let { tilt, jitter, air, gap } = { ...DEFAULTS, ...options };
  let id = options.id || `robla-logo-${++nextId}`;
  let placed = design.letters.map((letter) => measureLetter(doc, letter, tilt, jitter));
  let ascent = Math.max(...design.letters.map((letter) => -letter.face.glyphs[letter.char].top * UNIT));
  let baseline = CENTER_Y + ascent / 2;
  let bandFrom = Math.round((RASTER_TOP - X_HEIGHT) * SAMPLE);
  let first = placed[0];
  let markBand = markSide(baseline, first.bandLeft.length, 2, bandFrom);
  let markFull = markSide(baseline, first.fullLeft.length, 1, 0);
  let start = CONNECTOR_EDGE + Math.max(
    X_HEIGHT * gap / 100 - sideWhite(markBand, first.bandLeft, MARK_DEPTH),
    clearance(markFull, first.fullLeft, MARK_CLEAR),
  );
  let gaps = placed.map((item, index) => {
    if (!index) return 0;
    let prev = placed[index - 1];
    let target = air / 100 * (prev.letter.face.counter + item.letter.face.counter) / 2 * UNIT;
    return Math.max(
      target - sideWhite(prev.bandRight, item.bandLeft, Math.min(SIDE_DEPTH, target * 0.75)),
      clearance(prev.fullRight, item.fullLeft, LETTER_CLEAR),
    );
  });
  let natural = placed.reduce((sum, item, index) => sum + item.width + gaps[index], 0);
  let top = Math.min(...placed.map((item) => baseline + item.top));
  let bottom = Math.max(...placed.map((item) => baseline + item.bottom));
  // Fit the slot by width; a word that would grow too tall is capped by height and gets at most a
  // hair of extra air, the rest of the slot stays empty (spreading it would break the air).
  let slot = SLOT_RIGHT - start;
  let scale = slot / natural;
  let extra = 0;
  if ((bottom - top) * scale > MAX_WORD_HEIGHT) {
    scale = MAX_WORD_HEIGHT / (bottom - top);
    extra = Math.min(X_HEIGHT * 0.04, (slot / scale - natural) / (placed.length - 1));
  }
  let x = start;
  let letters = placed.map((item, index) => {
    if (index) x += gaps[index] + extra;
    let svg = letterPath(item.glyph, x - item.offset, baseline - item.lift * X_HEIGHT, item.angle, item.inkWidth);
    let slotLetter = { svg, middle: x + item.width / 2, width: item.width, baseline, strong: item.letter.strong, char: item.letter.char };
    x += item.width;
    return slotLetter;
  });
  let middle = (top + bottom) / 2;
  let wordTransform = `translate(${fixed(start)} ${CENTER_Y - WORD_LIFT}) scale(${fixed(scale, 4)}) translate(${fixed(-start)} ${fixed(-middle)})`;
  let word = letters.map((letter) => letter.svg).join('');
  return {
    id,
    viewBox: ROBLA_LOGO_VIEWBOX,
    svg: `${markSvg(id)}<g transform="${wordTransform}">${word}</g>`,
    fonts: design.letters.map((letter) => letter.face.name),
    frame: (angle, wordSvg, pause) => `${markSvg(id, angle, pause)}<g transform="${wordTransform}">${wordSvg}</g>`,
    letters,
  };
}

// A random face for a letter still spinning, scaled into that letter's final width.
function spinningLetter(letter, random) {
  let face = pickFrom(letter.strong ? STRONG : LIGHT, random);
  let glyph = face.glyphs[letter.char];
  let inkWidth = (glyph.x1 - glyph.x0) * UNIT;
  let scale = Math.min(1, letter.width * 1.08 / inkWidth);
  let x = letter.middle - inkWidth * scale / 2 - glyph.x0 * UNIT * scale;
  return letterPath(glyph, x, letter.baseline, 0, inkWidth, scale);
}

/**
 * Mounts the logo into `host` (its own <svg>, sized by CSS; it keeps the fixed aspect ratio).
 * With `intro` the letters flip through random fonts and stop one by one, left to right, while the
 * two connectors orbit the disc and land back in place. Returns { svg, next, show, destroy }.
 */
export function createRoblaLogo(host, options = {}) {
  let settings = { ...DEFAULTS, ...options };
  let doc = host.ownerDocument;
  let win = doc.defaultView;
  let svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', ROBLA_LOGO_VIEWBOX);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'robla');
  svg.style.display = 'block';
  host.appendChild(svg);
  let frameId = 0;
  let current = null;
  let reduceMotion = () => Boolean(win.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  let playIntro = (layout) => {
    let started = win.performance.now();
    let spinning = layout.letters.map(() => ({ next: 0, svg: '' }));
    let end = SPIN_START + SPIN_STEP * (layout.letters.length - 1) + SETTLE;
    let frame = (now) => {
      let t = now - started;
      let word = layout.letters.map((letter, index) => {
        let stop = SPIN_START + SPIN_STEP * index;
        if (t >= stop) {
          let settled = Math.min(1, (t - stop) / SETTLE);
          return settled < 1 ? `<g transform="translate(0 ${fixed(-2.2 * (1 - settled) ** 2)})">${letter.svg}</g>` : letter.svg;
        }
        let state = spinning[index];
        if (t >= state.next) {
          state.svg = spinningLetter(letter, settings.random);
          state.next = t + 38 + 170 * (t / stop) ** 3;
        }
        return state.svg;
      }).join('');
      const morphDuration = 140;
      const pause = ease(Math.max(0, Math.min(1, t / morphDuration, (end - t) / morphDuration)));
      svg.innerHTML = layout.frame(360 * CONNECTOR_TURNS * ease(Math.min(1, t / end)), word, pause);
      if (t < end) frameId = win.requestAnimationFrame(frame);
      else svg.innerHTML = layout.svg;
    };
    frameId = win.requestAnimationFrame(frame);
  };

  let show = (design, { intro = settings.intro } = {}) => {
    win.cancelAnimationFrame(frameId);
    current = design;
    let layout = buildRoblaLogo(design, settings, doc);
    if (intro && !reduceMotion()) playIntro(layout);
    else svg.innerHTML = layout.svg;
    return layout;
  };
  let next = (showOptions) => show(randomRoblaLogoDesign(settings), showOptions);
  let update = (changes) => {
    Object.assign(settings, changes);
    return current ? show(current, { intro: false }) : next();
  };
  let destroy = () => {
    win.cancelAnimationFrame(frameId);
    svg.remove();
  };
  next();
  return { svg, next, show, update, destroy, get design() { return current; } };
}
