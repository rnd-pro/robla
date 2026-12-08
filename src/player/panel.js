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
.panel[data-layout="inline"] {
  position: relative; left: auto; bottom: auto; transform: none; width: 100%;
}
.row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
[hidden] { display: none !important; }
button, select {
  font: inherit; color: inherit; background: transparent;
  border: 1px solid var(--robla-muted, #bbb); border-radius: 8px; padding: 4px 10px; cursor: pointer;
}
button { border: var(--robla-button-border, 1px solid var(--robla-muted, #bbb)); }
button:focus-visible, select:focus-visible, input:focus-visible { outline: 2px solid var(--robla-accent, #2b6cb0); }
.progress { flex: 1; accent-color: var(--robla-accent, #2b6cb0); }
.time { color: var(--robla-muted, #777); font-variant-numeric: tabular-nums; min-width: 6em; text-align: right; }
.panel[data-style="lesson"] {
  background: linear-gradient(var(--robla-glow, #f2c6bc), transparent 56%), var(--robla-bg, #f9f1ea);
  border: var(--robla-panel-border, 1px solid color-mix(in srgb, currentColor 12%, transparent));
  backdrop-filter: var(--robla-panel-backdrop, none);
  border-radius: var(--robla-radius, 22px); padding: var(--robla-panel-padding-block, 12px) 14px; gap: var(--robla-panel-row-gap, 9px);
}
.lesson-actions { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 6px; }
.lesson-actions .speed { justify-self: start; min-width: 50px; min-height: 34px; }
.lesson-extras { justify-self: end; display: flex; align-items: center; gap: 6px; }
.transport { display: flex; gap: 9px; align-items: center; }
.transport button { width: 38px; height: 38px; border-radius: 50%; font-size: 18px; padding: 0; }
.transport .primary {
  width: 54px; height: 54px;
  border: var(--robla-button-border, 2px solid var(--robla-accent, #a93830));
  color: var(--robla-accent, #a93830);
}
.steps { display: flex; gap: 4px; }
.steps button { flex: 1; min-width: 0; padding: 6px 0; border: 0; background: transparent; }
.steps button::after {
  content: ''; display: block; height: 8px; box-sizing: border-box; border-radius: 5px;
  border: var(--robla-button-border, 0);
  background: var(--robla-step-bg, transparent);
}
.steps button[data-past]::after,
.steps button[aria-current="step"]::after { background: var(--robla-step-done, var(--robla-accent, #a93830)); }
.steps button[aria-current="step"]::after {
  border: var(--robla-step-active-border, 3px solid currentColor);
  box-shadow: none;
}
.step-caption { text-align: center; font-weight: 600; }
`;

/**
 * @param {import('./player.js').TourPlayerOptions & object} player
 * @param {{
 *   host?: Element,
 *   labels?: Partial<Record<string, string>>,
 *   document?: Document,
 *   layout?: 'fixed' | 'inline',
 *   appearance?: 'standard' | 'lesson',
 *   targetId?: string,
 *   onSubtitlesChange?: (enabled: boolean) => void,
 *   skin?: Record<string, string>,
 *   controls?: Partial<Record<
 *     'previous' | 'play' | 'next' | 'details' | 'progress' | 'time' | 'speed' | 'subtitles',
 *     boolean
 *   >>,
 * }} [options]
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
  if (options.targetId) host.setAttribute('data-robla-panel-target', options.targetId);
  const root = host.attachShadow({ mode: 'open' });
  const style = doc.createElement('style');
  style.textContent = STYLE;
  root.appendChild(style);

  const panel = doc.createElement('div');
  panel.className = 'panel';
  panel.dataset.layout = options.layout ?? 'fixed';
  panel.dataset.style = options.appearance ?? 'standard';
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
  const details = button(doc, labels.details ?? 'Open details', () => {
    if (availableBranch) player.enterBranch(availableBranch.id);
  });
  details.hidden = true;
  let subtitlesOn = true;
  let subtitleToggle = button(doc, 'CC', () => {
    subtitlesOn = !subtitlesOn;
    subtitleToggle.setAttribute('aria-pressed', String(subtitlesOn));
    subtitle.hidden = !subtitlesOn || options.controls?.subtitles === false;
    options.onSubtitlesChange?.(subtitlesOn);
  });
  subtitleToggle.setAttribute('aria-label', labels.subtitles ?? 'Subtitles');
  subtitleToggle.setAttribute('aria-pressed', 'true');
  subtitleToggle.hidden = !options.onSubtitlesChange;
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
  let cycleRate = button(doc, '', () => {
    let index = PLAYBACK_RATES.indexOf(player.state().rate);
    player.setRate(PLAYBACK_RATES[(index + 1) % PLAYBACK_RATES.length]);
  });
  cycleRate.className = 'speed';
  progress.addEventListener('input', () => {
    const { duration } = player.state();
    player.seek((Number(progress.value) / 1000) * duration);
  });

  let lessonStyle = options.appearance === 'lesson';
  let steps = doc.createElement('div');
  let stepCaption = doc.createElement('div');
  let stepButtons = [];
  if (lessonStyle) {
    row.className = 'lesson-actions';
    let transport = doc.createElement('div');
    transport.className = 'transport';
    toggle.className = 'primary';
    previous.setAttribute('aria-label', labels.previous);
    previous.textContent = '⏮';
    next.setAttribute('aria-label', labels.next);
    next.textContent = '⏭';
    transport.append(previous, toggle, next);
    let extras = doc.createElement('div');
    extras.className = 'lesson-extras';
    extras.append(details, subtitleToggle);
    row.append(cycleRate, transport, extras);
    steps.className = 'steps';
    steps.hidden = options.controls?.progress === false;
    stepCaption.className = 'step-caption';
    stepCaption.hidden = options.controls?.time === false;
    stepButtons = player.timeline.turns.map((turn, index) => {
      let heading = labels.step ?? 'Step';
      let step = button(doc, '', () => player.seek(Math.max(0, turn.startMs - turn.leadInMs)));
      step.setAttribute('aria-label', `${heading} ${index + 1}`);
      steps.append(step);
      return step;
    });
  } else {
    row.append(previous, toggle, next, details, progress, time, rate, subtitleToggle);
  }
  panel.append(subtitle, row);
  if (lessonStyle) panel.append(steps, stepCaption);
  root.appendChild(panel);

  let controls = options.controls ?? {};
  for (let [name, element] of Object.entries({
    previous, play: toggle, next, progress, time,
    speed: lessonStyle ? cycleRate : rate, subtitles: subtitle,
  })) {
    element.hidden = controls[name] === false;
  }

  let skinProperties = [];
  let setSkin = (skin = {}) => {
    for (let property of skinProperties) panel.style.removeProperty(property);
    skinProperties = Object.keys(skin).filter((property) => /^--robla-[\w-]+$/u.test(property));
    for (let property of skinProperties) panel.style.setProperty(property, skin[property]);
  };
  setSkin(options.skin);

  let lastTurn = null;
  let lastWord = -2;
  let availableBranch = null;
  const render = () => {
    const state = player.state();
    toggle.textContent = state.playing ? labels.pause : labels.play;
    if (lessonStyle) {
      toggle.setAttribute('aria-label', toggle.textContent);
      toggle.textContent = state.playing ? 'Ⅱ' : '▶';
      let turns = player.timeline.turns;
      let index = Math.max(0, turns.findLastIndex((turn) => turn.startMs - turn.leadInMs <= state.position));
      for (let [stepIndex, step] of stepButtons.entries()) {
        step.toggleAttribute('data-past', stepIndex < index);
        step.setAttribute('aria-current', stepIndex === index ? 'step' : 'false');
      }
      stepCaption.textContent = turns.length ? `${labels.step ?? 'Step'} ${index + 1} / ${turns.length}` : '';
    }
    toggle.setAttribute('aria-pressed', String(state.playing));
    if (state.duration > 0) progress.value = String(Math.round((state.position / state.duration) * 1000));
    time.textContent = `${format(state.position)} / ${format(state.duration)}`;
    if (Number(rate.value) !== state.rate) rate.value = String(state.rate);
    if (lessonStyle) {
      cycleRate.textContent = `${state.rate}×`;
      cycleRate.setAttribute('aria-label', `${labels.speed}: ${state.rate}×`);
    }

    const view = player.subtitle();
    availableBranch = view.turn ? player.timeline.branches[view.turn] ?? null : null;
    details.hidden = controls.details === false || !availableBranch;
    if (availableBranch) details.textContent = availableBranch.label || labels.details || 'Open details';
    if (view.turn !== lastTurn || view.wordIndex !== lastWord) {
      lastTurn = view.turn;
      lastWord = view.wordIndex;
      subtitle.replaceChildren(...wordNodes(doc, view.words, view.wordIndex));
    }
  };

  const unsubscribe = player.subscribe(render);
  render();

  const target = options.host ?? doc.body;
  target.appendChild(host);

  return {
    element: host,
    setSkin,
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

function wordNodes(doc, words, activeIndex) {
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
