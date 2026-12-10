// How an avatar moves to music: each move is a handler that lands on the beat, is driven by one band of the track and
// is added to what the avatar does anyway. Pure: no DOM, no timers.
import { BEATS_PER_BAR, MUSIC_BANDS } from '../music.js';

/** A body falls into a beat quickly and leaves it slowly: the last share of a beat is the fall into the next one. */
const FALL_SHARE = 0.32;
/** Seconds to start or stop dancing, and to change between singing and listening. */
const LEVEL_SECONDS = 0.45;
const SINGING_SECONDS = 0.3;
/** A quiet beat keeps this share of a move, so the body keeps time instead of twitching at single hits. */
const STEADY_SHARE = 0.45;
/** Below this energy the music is too quiet to dance to. */
const STILL_ENERGY = 0.15;

const ease = (x) => x * x * (3 - 2 * x);
const mix = (a, b, x) => a + (b - a) * x;

/** 1 on every beat and 0 between two, scaled by how hard the beat's band hits. */
const landing = ({ beat, next, share, band }) => {
  let strength = (at) => STEADY_SHARE + (1 - STEADY_SHARE) * at[band];
  let fall = 1 - FALL_SHARE;
  return share < fall ? strength(beat) * (1 - ease(share / fall)) : strength(next) * ease((share - fall) / FALL_SHARE);
};

/**
 * The moves a character can declare in its `groove`. `band` is the band a move listens to unless the character names
 * another, `singing` and `listening` how much of it is left in each role: a singer keeps the head steady and works
 * with the hands and body, a listener nods along.
 *
 * @type {Readonly<Record<string, { band: string, singing: number, listening: number,
 *   at: (moment: any, options: any) => Record<string, number> }>>}
 */
export const GROOVE_MOVES = Object.freeze({
  /** The head drops on the beat. */
  nod: {
    band: 'low', singing: 0.35, listening: 1,
    at: (moment) => ({ 'head.pitch': -landing(moment) }),
  },
  /** The shoulders sink on the beat. */
  bounce: {
    band: 'low', singing: 1, listening: 0.8,
    at: (moment) => ({ breath: -landing(moment) }),
  },
  /** The body goes from side to side, one side every `beats` beats; the head stays behind it. */
  sway: {
    band: 'low', singing: 1, listening: 0.7,
    at: ({ index, share, beat, next, band }, { beats = 2 }) => {
      let travelled = ((index % beats) + share) / beats;
      let side = Math.floor(index / beats) % 2 ? -1 : 1;
      let strength = STEADY_SHARE + (1 - STEADY_SHARE) * mix(beat[band], next[band], share);
      let lean = side * Math.cos(Math.PI * travelled) * strength;
      return { 'body.yaw': lean, 'head.roll': -0.4 * lean };
    },
  },
  /** The hands open on the second and fourth beats of the bar, together or by turns (`alternate`). */
  hands: {
    band: 'mid', singing: 1, listening: 0.35,
    at: (moment, { alternate = false }) => {
      let { beat, next, share } = moment;
      let { bar } = share < 1 - FALL_SHARE ? beat : next;
      if (bar % 2 === 0) return {};
      let open = landing(moment);
      return { 'arm.l.wave': alternate && bar === 3 ? 0 : open, 'arm.r.wave': alternate && bar === 1 ? 0 : open };
    },
  },
  /** The head lifts a little between two beats, with the hats. */
  lift: {
    band: 'high', singing: 0.3, listening: 1,
    at: ({ beat, share, band }) => ({ 'head.pitch': beat[band] * Math.sin(Math.PI * share) ** 2 }),
  },
});

/** How a character that declares no `groove` moves: a gentle sway and nod. */
export const DEFAULT_GROOVE = Object.freeze({
  nod: { amount: 0.25 },
  bounce: { amount: 0.4 },
  sway: { amount: 0.3 },
  hands: { amount: 0.15 },
});

const MOVE_KEYS = ['amount', 'band', 'beats', 'alternate'];

/**
 * @param {any} groove the `groove` entry of `avatar.json`
 * @returns {string[]} what is wrong with it
 */
export function checkGroove(groove) {
  if (!groove || typeof groove !== 'object' || Array.isArray(groove)) return ['groove must be an object of moves'];
  return Object.entries(groove).flatMap(([name, move]) => {
    let label = `groove "${name}"`;
    if (!Object.hasOwn(GROOVE_MOVES, name)) return [`${label}: unknown move; known: ${Object.keys(GROOVE_MOVES).join(', ')}`];
    let errors = Object.keys(move ?? {}).filter((key) => !MOVE_KEYS.includes(key)).map((key) => `${label}: unknown key "${key}"`);
    if (!(Number.isFinite(move?.amount) && move.amount >= 0 && move.amount <= 1)) errors.push(`${label}: amount must lie in 0..1`);
    if (move?.band !== undefined && !MUSIC_BANDS.includes(move.band)) errors.push(`${label}: band must be one of ${MUSIC_BANDS.join(', ')}`);
    if (move?.beats !== undefined && ![1, 2, BEATS_PER_BAR].includes(move.beats)) errors.push(`${label}: beats must be 1, 2 or ${BEATS_PER_BAR}`);
    if (move?.alternate !== undefined && typeof move.alternate !== 'boolean') errors.push(`${label}: alternate must be true or false`);
    return errors;
  });
}

/**
 * @param {Record<string, { amount: number, band?: string, beats?: number, alternate?: boolean }>} [groove]
 * @returns {{ at: (clock: { playing: boolean, positionMs: number, beats: import('../music.js').MusicBeat[] } | null,
 *   role: { singing: boolean, dtMs: number }) => Record<string, number> }} `at` gives what to add to each parameter
 *   now. It keeps the last music it heard, so a dance eases out when the music stops instead of breaking off.
 */
export function createGrooveDriver(groove = DEFAULT_GROOVE) {
  let moves = Object.entries(groove).map(([name, options]) => ({ ...GROOVE_MOVES[name], options }));
  let level = 0;
  let voice = 0;
  let heard = null;
  let toward = (from, to, dtMs, seconds) => from + (to - from) * (1 - Math.exp(-dtMs / 1000 / seconds));

  let momentAt = ({ beats, positionMs }) => {
    let [low, high] = [0, beats.length];
    while (low < high) {
      let middle = (low + high) >> 1;
      if (beats[middle].ms <= positionMs) low = middle + 1;
      else high = middle;
    }
    let at = low - 1;
    let [beat, next] = [beats[at], beats[at + 1]];
    if (!beat || !next) return null;
    // Sides are counted from a downbeat, so a change of side falls on the bar's own beats.
    let downbeat = beats.findIndex(({ bar }) => bar === 0);
    let index = at + ((BEATS_PER_BAR * 2 - downbeat) % (BEATS_PER_BAR * 2));
    return { index, beat, next, share: (positionMs - beat.ms) / (next.ms - beat.ms) };
  };

  return {
    at(clock, { singing, dtMs }) {
      if (clock?.beats?.length) heard = clock;
      let moment = heard && momentAt(heard);
      let energy = moment ? mix(moment.beat.energy, moment.next.energy, moment.share) : 0;
      let wanted = clock?.playing && moment ? Math.max(0, (energy - STILL_ENERGY) / (1 - STILL_ENERGY)) : 0;
      level = toward(level, wanted, dtMs, LEVEL_SECONDS);
      voice = toward(voice, singing ? 1 : 0, dtMs, SINGING_SECONDS);
      let sum = {};
      if (!moment || level < 0.001) return sum;
      for (let { at, options, ...move } of moves) {
        let amount = options.amount * level * mix(move.listening, move.singing, voice);
        for (let [id, value] of Object.entries(at({ ...moment, band: options.band ?? move.band }, options))) {
          sum[id] = (sum[id] ?? 0) + value * amount;
        }
      }
      return sum;
    },
  };
}
