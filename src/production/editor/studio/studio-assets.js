import Symbiote, { css, html } from '@symbiotejs/symbiote';
import 'symbiote-ui/control/button';
import 'symbiote-ui/control/Field/Field.js';
import 'symbiote-ui/control/segmented-control';
import 'symbiote-ui/display/EmptyState/EmptyState.js';
import { ASSET_DRAG_TYPE, dragPayload, filterCards, offeredFilters } from './studio-assets-model.js';
import { STUDIO_TEXT } from './studio-text.js';

const TEXT = STUDIO_TEXT.assets;

/** The button text of each card action. */
const ACTION_TEXT = {
  place: TEXT.place,
  register: TEXT.register,
  add: TEXT.addActor,
};

/**
 * @param {string[]} values
 * @param {Record<string, string>} labels
 */
function segmentButtons(values, labels) {
  return values.map((value) => Object.assign(document.createElement('button'), {
    type: 'button',
    value,
    textContent: labels[value] ?? value,
  }));
}

/**
 * `<robla-studio-assets>`: the scene's assets as a thumbnail grid or a list, with a search, a kind filter (plates,
 * unregistered files, avatars) and an origin filter, each offered only when some card has it. A card is dragged
 * onto the stage (`ASSET_DRAG_TYPE`), or its button does the same: it emits `studio-asset-action` with the card;
 * the host places, registers or adds it through the scene session. Set `cards` (studio-assets-model.js) and
 * `editable`; `originLabels` names the origins.
 */
export class RoblaStudioAssets extends Symbiote {
  init$ = {
    rows: [],
    view: 'grid',
    noCards: true,
    noMatch: false,
    emptyText: TEXT.empty,
    countText: '',
  };

  /** @type {import('./studio-assets-model.js').AssetCard[]} */
  #cards = [];
  #editable = false;
  /** Whether the template is in place: cards set before it are shown then. */
  #rendered = false;
  /** @type {Record<string, string>} */
  originLabels = {};
  /** @type {import('./studio-assets-model.js').AssetFilter} */
  #filter = {
    kind: 'all',
    origin: '',
    text: '',
  };

  get cards() {
    return this.#cards;
  }

  set cards(cards) {
    this.#cards = cards;
    this.#offerFilters();
    this.#show();
  }

  get editable() {
    return this.#editable;
  }

  set editable(editable) {
    this.#editable = editable;
    this.#show();
  }

  #offerFilters() {
    if (!this.#rendered) return;
    let { kinds, origins } = offeredFilters(this.#cards);
    if (!kinds.includes(this.#filter.kind ?? 'all')) this.#filter.kind = kinds[0] ?? 'all';
    if (!origins.includes(this.#filter.origin ?? '')) this.#filter.origin = '';
    let kind = this.ref.kind;
    kind.replaceChildren(...segmentButtons(kinds, TEXT.kinds));
    kind.hidden = kinds.length < 2;
    kind.value = this.#filter.kind;
    let origin = this.ref.origin;
    origin.replaceChildren(new Option(TEXT.anyOrigin, ''), ...origins.map((value) => new Option(this.originLabels[value] ?? value, value)));
    origin.value = this.#filter.origin;
    this.ref.originField.hidden = !origins.length;
  }

  #show() {
    if (!this.#rendered) return;
    let shown = filterCards(this.#cards, this.#filter);
    let editable = this.#editable;
    this.$.rows = shown.map((card) => ({
      key: card.key,
      kind: card.kind,
      title: card.title,
      detail: card.detail,
      thumb: card.thumb,
      noThumb: !card.thumb,
      icon: card.icon,
      inScene: card.uses > 0,
      usesText: card.uses ? TEXT.placedCount(card.uses) : '',
      actionText: ACTION_TEXT[card.action],
      draggable: String(editable),
      canAct: editable && !(card.action === 'add' && card.uses > 0),
      dragText: editable ? TEXT.dragHint : '',
      onAct: () => this.dispatchEvent(new CustomEvent('studio-asset-action', {
        bubbles: true,
        composed: true,
        detail: card,
      })),
      onDragStart: (/** @type {DragEvent} */ event) => {
        if (!editable || !event.dataTransfer) return;
        event.dataTransfer.setData(ASSET_DRAG_TYPE, dragPayload(card));
        event.dataTransfer.effectAllowed = 'copy';
      },
    }));
    this.$.noCards = !this.#cards.length;
    this.$.noMatch = Boolean(this.#cards.length) && !shown.length;
    this.$.countText = `${shown.length}/${this.#cards.length}`;
  }

  renderCallback() {
    this.ref.view.replaceChildren(...segmentButtons(['grid', 'list'], {
      grid: TEXT.grid,
      list: TEXT.list,
    }));
    this.ref.view.addEventListener('sn-segmented-change', () => {
      this.$.view = this.ref.view.value;
    });
    this.sub('view', (view) => {
      this.ref.view.value = view;
      this.setAttribute('view', view);
    });
    this.ref.kind.addEventListener('sn-segmented-change', () => {
      this.#filter.kind = /** @type {any} */ (this.ref.kind.value);
      this.#show();
    });
    this.ref.origin.addEventListener('change', () => {
      this.#filter.origin = this.ref.origin.value;
      this.#show();
    });
    this.ref.search.addEventListener('input', () => {
      this.#filter.text = this.ref.search.value;
      this.#show();
    });
    this.#rendered = true;
    this.#offerFilters();
    this.#show();
  }
}

RoblaStudioAssets.template = html`
  <div class="filters">
    <sn-field class="search">
      <label slot="label">${TEXT.search}</label>
      <input ref="search" type="search" autocomplete="off" aria-label="${TEXT.search}">
    </sn-field>
    <sn-segmented-control ref="kind" value="all" aria-label="${TEXT.kind}"></sn-segmented-control>
    <sn-field ref="originField">
      <label slot="label">${TEXT.origin}</label>
      <select ref="origin" aria-label="${TEXT.origin}"></select>
    </sn-field>
    <sn-segmented-control ref="view" value="grid" aria-label="${TEXT.view}"></sn-segmented-control>
    <small class="count" aria-live="polite">{{countText}}</small>
  </div>
  <sn-empty-state ${{'@hidden': '!noCards'}}>${TEXT.empty}</sn-empty-state>
  <sn-empty-state ${{'@hidden': '!noMatch'}}>${TEXT.none}</sn-empty-state>
  <ul class="cards" itemize="rows" aria-label="${TEXT.title}">
    <template>
      <li ${{'@draggable': 'draggable', '@data-kind': 'kind', '@data-in-scene': 'inScene', '@title': 'dragText', ondragstart: 'onDragStart'}}>
        <span class="thumb">
          <img alt="" loading="lazy" decoding="async" ${{'@src': 'thumb', '@hidden': 'noThumb'}}>
          <span class="material-symbols-outlined" aria-hidden="true" ${{'@hidden': '!noThumb'}}>{{icon}}</span>
        </span>
        <span class="text">
          <strong>{{title}}</strong>
          <small>{{detail}} {{usesText}}</small>
        </span>
        <sn-button size="sm" ${{onclick: 'onAct', '@hidden': '!canAct'}}>{{actionText}}</sn-button>
      </li>
    </template>
  </ul>
`;

RoblaStudioAssets.rootStyles = css`
  robla-studio-assets {
    --studio-card-min: calc(var(--sn-step-12) * 4);

    display: flex;
    flex-direction: column;
    gap: var(--sn-space-sm);
    height: 100%;
    box-sizing: border-box;
    padding: var(--sn-space-sm);
    overflow: hidden;
    container-type: inline-size;

    & .filters {
      display: flex;
      flex-wrap: wrap;
      align-items: end;
      gap: var(--sn-space-sm);

      & sn-field {
        margin: 0;
      }

      & .search {
        flex: 1 1 calc(var(--sn-step-12) * 5);
        min-width: 0;
      }

      & .count {
        margin-inline-start: auto;
        color: var(--sn-sys-on-surface-faint);
        font-family: var(--sn-font-mono);
        font-size: var(--sn-text-xs);
      }
    }

    & .cards {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(var(--studio-card-min), 1fr));
      align-content: start;
      gap: var(--sn-space-sm);
      min-height: 0;
      margin: 0;
      padding: 0;
      overflow: auto;
      list-style: none;
    }

    & li {
      display: grid;
      grid-template-rows: auto auto auto;
      gap: var(--sn-space-xs);
      min-width: 0;
      padding: var(--sn-space-xs);
      border: 1px solid var(--sn-sys-outline, var(--sn-sys-surface-sunken));
      border-radius: var(--sn-radius-sm, 0);
      background: var(--sn-sys-surface-raised);

      &[draggable='true'] {
        cursor: grab;
      }

      &[data-in-scene] {
        border-color: var(--sn-sys-accent);
      }

      & .thumb {
        display: grid;
        place-items: center;
        aspect-ratio: 16 / 9;
        overflow: hidden;
        /* The editor's checker (avatar-editor.css.js) at half its size. */
        background: repeating-conic-gradient(var(--checker-light, var(--sn-sys-surface-raised)) 0 25%, var(--checker-dark, var(--sn-sys-surface-sunken)) 0 50%) 0 0 / var(--sn-step-4) var(--sn-step-4);

        & img {
          width: 100%;
          height: 100%;
          object-fit: contain;
        }

        & .material-symbols-outlined {
          color: var(--sn-sys-on-surface-faint);
          font-size: var(--sn-text-xl);
        }
      }

      & .text {
        display: grid;
        min-width: 0;

        & :is(strong, small) {
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        & strong {
          font-size: var(--sn-text-sm);
        }

        & small {
          color: var(--sn-sys-on-surface-faint);
          font-size: var(--sn-text-xs);
        }
      }

      & sn-button {
        justify-self: start;
      }
    }

    &[view='list'] {
      & .cards {
        grid-template-columns: minmax(0, 1fr);
      }

      & li {
        grid-template-columns: calc(var(--sn-step-12) * 2) minmax(0, 1fr) auto;
        grid-template-rows: auto;
        align-items: center;
      }
    }

    @container (width < 260px) {
      & .filters sn-segmented-control {
        flex-basis: 100%;
      }
    }
  }
`;

RoblaStudioAssets.reg('robla-studio-assets');
