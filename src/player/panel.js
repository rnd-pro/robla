/**
 * Default control panel: Play/Pause, previous/next turn, progress, rate and
 * subtitles. Rendered in a Shadow DOM and themed with CSS custom properties:
 *   --robla-bg, --robla-fg, --robla-accent, --robla-muted, --robla-radius
 */
import { PLAYBACK_RATES } from './player.js';

const STYLE = `
:host { all: initial; font: 14px/1.4 system-ui, sans-serif; }
.panel {
  position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%);
  width: min(720px, calc(100vw - 32px)); box-sizing: border-box;
  background: var(--robla-bg, #fff); color: var(--robla-fg, #1a1a1a);
  border-radius: var(--robla-radius, 12px); padding: 12px 16px;
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.18); z-index: 2147483001;
  display: grid; gap: 8px;
}
.subtitle { min-height: 2.8em; color: var(--robla-fg, #1a1a1a); }
.subtitle .word.on { color: var(--robla-accent, #2b6cb0); font-weight: 600; }
.row { display: flex; align-items: center; gap: 8px; }
button, select {
  font: inherit; color: inherit; background: transparent;
  border: 1px solid var(--robla-muted, #bbb); border-radius: 8px; padding: 4px 10px; cursor: pointer;
}
button:focus-visible, select:focus-visible, input:focus-visible { outline: 2px solid var(--robla-accent, #2b6cb0); }
.progress { flex: 1; accent-color: var(--robla-accent, #2b6cb0); }
.time { color: var(--robla-muted, #777); font-variant-numeric: tabular-nums; min-width: 6em; text-align: right; }
`;

/**
 * @param {import('./player.js').TourPlayerOptions & object} player
 * @param {{ host?: Element, labels?: Partial<Record<string,string>>, document?: Document }} [options]
 */
export function mountTourPanel(player, options = {}) {
  const doc = options.document ?? globalThis.document;
  const labels = {
    play: 'Play',
    pause: 'Pause',
    previous: 'Previous',
    next: 'Next',
    speed: 'Speed',
    ...options.labels,
  };
  const host = doc.createElement('div');
  host.setAttribute('data-robla-panel', '');
  const root = host.attachShadow({ mode: 'open' });
  const style = doc.createElement('style');
  style.textContent = STYLE;
  root.appendChild(style);

  const panel = doc.createElement('div');
  panel.className = 'panel';
  panel.setAttribute('role', 'region');
  panel.setAttribute('aria-label', 'Tour controls');

  const subtitle = doc.createElement('div');
  subtitle.className = 'subtitle';
  subtitle.setAttribute('aria-live', 'polite');

  const row = doc.createElement('div');
  row.className = 'row';
  const previous = button(doc, labels.previous, () => player.seekTurn(-1));
  const toggle = button(doc, labels.play, () => player.toggle());
  const next = button(doc, labels.next, () => player.seekTurn(1));
  const progress = doc.createElement('input');
  progress.type = 'range';
  progress.min = '0';
  progress.max = '1000';
  progress.step = '1';
  progress.className = 'progress';
  progress.setAttribute('aria-label', 'Position');
  const time = doc.createElement('span');
  time.className = 'time';
  const rate = doc.createElement('select');
  rate.setAttribute('aria-label', labels.speed);
  for (const value of PLAYBACK_RATES) {
    const option = doc.createElement('option');
    option.value = String(value);
    option.textContent = `${value}×`;
    rate.appendChild(option);
  }
  rate.addEventListener('change', () => player.setRate(Number(rate.value)));
  progress.addEventListener('input', () => {
    const { duration } = player.state();
    player.seek((Number(progress.value) / 1000) * duration);
  });

  row.append(previous, toggle, next, progress, time, rate);
  panel.append(subtitle, row);
  root.appendChild(panel);

  let lastTurn = null;
  let lastWord = -2;
  const render = () => {
    const state = player.state();
    toggle.textContent = state.playing ? labels.pause : labels.play;
    toggle.setAttribute('aria-pressed', String(state.playing));
    if (state.duration > 0) progress.value = String(Math.round((state.position / state.duration) * 1000));
    time.textContent = `${format(state.position)} / ${format(state.duration)}`;
    if (Number(rate.value) !== state.rate) rate.value = String(state.rate);

    const view = player.subtitle();
    if (view.turn !== lastTurn || view.wordIndex !== lastWord) {
      lastTurn = view.turn;
      lastWord = view.wordIndex;
      subtitle.replaceChildren(...wordNodes(doc, view.text, view.wordIndex));
    }
  };

  const unsubscribe = player.subscribe(render);
  render();

  const target = options.host ?? doc.body;
  target.appendChild(host);

  return {
    element: host,
    unmount() {
      unsubscribe();
      host.remove();
    },
  };
}

function button(doc, label, onClick) {
  const element = doc.createElement('button');
  element.type = 'button';
  element.textContent = label;
  element.addEventListener('click', onClick);
  return element;
}

function wordNodes(doc, text, activeIndex) {
  const words = String(text).split(/\s+/u).filter(Boolean);
  return words.flatMap((word, index) => {
    const span = doc.createElement('span');
    span.className = index === activeIndex ? 'word on' : 'word';
    span.textContent = word;
    return index < words.length - 1 ? [span, doc.createTextNode(' ')] : [span];
  });
}

function format(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}
