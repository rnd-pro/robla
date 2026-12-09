import Symbiote, { html } from '@symbiotejs/symbiote';
import { PLAYBACK_RATES, createTourPlayer } from '../player/player.js';
import { createDomPresenter, defaultResolveTarget } from '../player/presenter.js';
import { NO_SUBTITLE } from './robla-captions.js';
import { playerStyles } from './robla-player.css.js';

let unnamedPlayers = 0;

const formatTime = (ms) => {
  let total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

const turnStart = (turn) => Math.max(0, turn.startMs - turn.leadInMs);

/**
 * `<robla-player>`: a tour with its control panel. The tour comes from `src` (a compiled project URL), the
 * `project` property (both build a player with the DOM presenter) or the `player` property (an engine player the
 * page built, which it keeps owning); `narrate(options)` plays a narrated tour instead. Attributes: `appearance` (standard | lesson), `layout` (fixed | inline),
 * `hide` (space-separated controls: previous play next details cc progress time speed subtitles) and the
 * `label-<key>` texts. Every engine event is dispatched as `robla-<type>`; the subtitles toggle as
 * `robla-subtitles` with `{ on }`. Components sharing its `ctx` follow it: `<robla-captions>`, `<robla-avatar>`.
 */
export class RoblaPlayer extends Symbiote {
  init$ = {
    '@label-controls': '',
    '@label-play': '',
    '@label-pause': '',
    '@label-previous': '',
    '@label-next': '',
    '@label-position': '',
    '@label-speed': '',
    '@label-subtitles': '',
    '@label-cc': '',
    '@label-step': '',
    '@label-details': '',
    '*subtitle': NO_SUBTITLE,
    '*subtitlesOn': true,
    '*player': null,
    src: '',
    playing: false,
    rate: PLAYBACK_RATES[1],
    progress: 0,
    timeText: '',
    hasBranch: false,
    branchLabel: '',
    step: 0,
    stepCount: 0,
    ccPressed: 'true',
    '+playLabel': () => this.$[this.$.playing ? '@label-pause' : '@label-play'],
    '+playGlyph': () => (this.$.playing ? 'Ⅱ' : '▶'),
    '+rateText': () => `${this.$.rate}×`,
    '+speedLabel': () => `${this.$['@label-speed']}: ${this.$.rate}×`,
    '+detailsText': () => this.$.branchLabel || this.$['@label-details'],
    '+stepCaption': () => (this.$.stepCount ? `${this.$['@label-step']} ${this.$.step + 1} / ${this.$.stepCount}` : ''),
  };

  #player = null;
  #owner = null;
  #tour = null;
  #unsubscribe = null;
  #branch = null;

  /** The engine player (`createTourPlayer`) driving the panel. */
  get player() {
    return this.#player;
  }

  set player(player) {
    this.#attach(player, null);
  }

  /** @param {object} project a compiled project */
  set project(project) {
    let player = createTourPlayer({
      project,
      presenter: createDomPresenter(),
    });
    this.#attach(player, player);
  }

  /** The narrated tour (`createNarratedTour`) the player plays, if any: its cursor, speech clock and export hooks. */
  get tour() {
    return this.#tour;
  }

  /**
   * Plays a narrated tour: `createNarratedTour` of `robla/player/recording` (see `loadRecordings`), which the
   * player owns from now on. By default the robot rests at the player, targets are `data-tour` names and a presented
   * click clicks its target. `avatarAdapter` may be a `<robla-avatar>`.
   * @param {object} options the options of `createNarratedTour`
   */
  async narrate(options) {
    let { createNarratedTour } = await import('../player/recording.js');
    let tour = createNarratedTour({
      anchor: this,
      resolveTarget: (id) => defaultResolveTarget(id),
      onClick: (target) => target.click(),
      ...options,
    });
    this.#attach(tour.player, tour);
    this.#tour = tour;
    return tour;
  }

  /** Records the narrated tour from the start into a video (`recordNarratedTour`). */
  async record(options) {
    let { recordNarratedTour } = await import('../player/recording.js');
    return recordNarratedTour(this.#tour, options);
  }

  connectedCallback() {
    // The panel's own captions join the player's context, so the player always has one.
    if (!this.hasAttribute('ctx')) this.setAttribute('ctx', `robla-player-${++unnamedPlayers}`);
    super.connectedCallback();
  }

  onPrevious() {
    this.#player?.seekTurn(-1);
  }

  onPlay() {
    this.#player?.toggle();
  }

  onNext() {
    this.#player?.seekTurn(1);
  }

  onDetails() {
    if (this.#branch) this.#player.enterBranch(this.#branch.id);
  }

  onCc() {
    let on = !this.$['*subtitlesOn'];
    this.$['*subtitlesOn'] = on;
    this.$.ccPressed = String(on);
    this.dispatchEvent(new CustomEvent('robla-subtitles', {
      bubbles: true,
      detail: {
        on,
      },
    }));
  }

  onSpeed() {
    let index = PLAYBACK_RATES.indexOf(this.$.rate);
    this.#player?.setRate(PLAYBACK_RATES[(index + 1) % PLAYBACK_RATES.length]);
  }

  /** @param {InputEvent & { target: HTMLInputElement }} event */
  onSeek(event) {
    if (!this.#player) return;
    this.#player.seek((Number(event.target.value) / 1000) * this.#player.state().duration);
  }

  /**
   * @param {object | null} player
   * @param {{ destroy: () => void } | null} owner what to destroy when the player is replaced or removed: the player
   *   the component built, the narrated tour, or nothing for a player the page owns
   */
  #attach(player, owner) {
    this.#unsubscribe?.();
    this.#unsubscribe = null;
    if (owner !== this.#owner) {
      this.#owner?.destroy();
      this.#owner = owner;
      this.#tour = null;
    }
    this.#player = player;
    if (!this.ref?.steps) return;
    this.$['*player'] = player;
    if (!player) return;
    this.#unsubscribe = player.subscribe((event) => {
      this.#sync();
      let { type, ...detail } = event;
      this.dispatchEvent(new CustomEvent(`robla-${type}`, {
        bubbles: true,
        detail,
      }));
    });
    this.#renderSteps();
    this.#sync();
  }

  #renderSteps() {
    let turns = this.#player?.timeline.turns ?? [];
    this.ref.steps.replaceChildren(...turns.map((turn, index) => {
      let step = document.createElement('button');
      step.type = 'button';
      step.setAttribute('aria-label', `${this.$['@label-step']} ${index + 1}`);
      step.addEventListener('click', () => this.#player.seek(turnStart(turn)));
      return step;
    }));
    this.$.stepCount = turns.length;
    this.#markSteps();
  }

  #markSteps() {
    for (let [index, step] of [...this.ref.steps.children].entries()) {
      step.toggleAttribute('data-past', index < this.$.step);
      step.setAttribute('aria-current', index === this.$.step ? 'step' : 'false');
    }
  }

  /**
   * Publishes only the values that changed: the engine reports every frame.
   * @param {Record<string, unknown>} values
   */
  #publish(values) {
    for (let [key, value] of Object.entries(values)) {
      if (this.$[key] !== value) this.$[key] = value;
    }
  }

  #sync() {
    let state = this.#player.state();
    let view = this.#player.subtitle();
    let { turns, branches } = this.#player.timeline;
    let step = Math.max(0, turns.findLastIndex((turn) => turnStart(turn) <= state.position));
    let shown = this.$['*subtitle'];
    this.#branch = view.turn ? branches[view.turn] ?? null : null;
    let changedStep = step !== this.$.step;
    this.#publish({
      playing: state.playing,
      rate: state.rate,
      progress: state.duration > 0 ? Math.round((state.position / state.duration) * 1000) : 0,
      timeText: `${formatTime(state.position)} / ${formatTime(state.duration)}`,
      hasBranch: Boolean(this.#branch),
      branchLabel: this.#branch?.label ?? '',
      step,
    });
    if (changedStep) this.#markSteps();
    if (view.turn !== shown.turn || view.wordIndex !== shown.wordIndex) this.$['*subtitle'] = view;
  }

  renderCallback() {
    this.sub('@label-step', () => this.#renderSteps(), false);
    this.sub('src', async (url) => {
      if (url) this.project = await (await fetch(url)).json();
    });
    if (this.#player) this.#attach(this.#player, this.#owner);
  }

  destroyCallback() {
    this.#attach(null, null);
  }
}

RoblaPlayer.bindAttributes({
  src: 'src',
});

RoblaPlayer.template = html`
  <div class="panel" role="region" ${{'@aria-label': '@label-controls'}}>
    <robla-captions></robla-captions>
    <div class="actions">
      <div class="transport">
        <button type="button" class="previous" ${{onclick: 'onPrevious', '@aria-label': '@label-previous'}}>⏮</button>
        <button type="button" class="play" ${{onclick: 'onPlay', '@aria-label': '+playLabel', textContent: '+playGlyph'}}></button>
        <button type="button" class="next" ${{onclick: 'onNext', '@aria-label': '@label-next'}}>⏭</button>
      </div>
      <div class="extras">
        <button type="button" class="details" ${{onclick: 'onDetails', textContent: '+detailsText', '@hidden': '!hasBranch'}}></button>
        <button type="button" class="cc" ${{onclick: 'onCc', textContent: '@label-cc', '@aria-label': '@label-subtitles', '@aria-pressed': 'ccPressed'}}></button>
      </div>
      <input type="range" class="progress" min="0" max="1000" step="1" ${{oninput: 'onSeek', value: 'progress', '@aria-label': '@label-position'}}>
      <span class="time" ${{textContent: 'timeText'}}></span>
      <button type="button" class="speed" ${{onclick: 'onSpeed', textContent: '+rateText', '@aria-label': '+speedLabel'}}></button>
    </div>
    <div class="steps" ref="steps"></div>
    <div class="step-caption" ${{textContent: '+stepCaption'}}></div>
  </div>
`;

RoblaPlayer.shadowStyles = playerStyles;

RoblaPlayer.reg('robla-player');
