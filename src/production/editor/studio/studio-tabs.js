import Symbiote, { css, html } from '@symbiotejs/symbiote';
import 'symbiote-ui/control/button';
import 'symbiote-ui/layout/ProjectTabs/ProjectTabs.js';
import 'symbiote-ui/menu/Menu/Menu.js';
import { addMenuOf, studioTabs } from './studio-tabs-model.js';
import { STUDIO_TEXT } from './studio-text.js';

/**
 * @param {string} type
 * @param {Record<string, unknown>} detail
 */
function studioEvent(type, detail) {
  return new CustomEvent(type, {
    bubbles: true,
    composed: true,
    detail,
  });
}

/**
 * @param {string} label
 * @param {Array<{ icon: string, text: string, onSelect: () => void }>} items
 */
function menuGroup(label, items) {
  let group = document.createElement('sn-menu-group');
  group.setAttribute('label', label);
  group.append(...items.map(({ icon, text, onSelect }) => {
    let item = document.createElement('sn-menu-item');
    item.setAttribute('icon', icon);
    item.textContent = text;
    item.addEventListener('sn-menu-item-select', onSelect);
    return item;
  }));
  return group;
}

/**
 * `<robla-studio-tabs>`: the Studio's tab strip over symbiote-ui's project tabs. Each open folder is a tab with its
 * friendly name and type icon (the first is the home tab, as in the editor); a dot marks unsaved changes; the tooltip
 * and, on demand, the path line give the folder. The + menu creates a scene in a served scene folder that has none
 * and switches to any open tab. It changes nothing itself: it emits `studio-tab-select` and `studio-new-scene`
 * (`detail.id`) for the editor shell to act on.
 *
 * `setTabs(sessions, activeId)` takes the sessions as studio-tabs-model.js reads them.
 */
export class RoblaStudioTabs extends Symbiote {
  init$ = {
    path: '',
    pathShown: false,
    pathTitle: STUDIO_TEXT.showPath,
    onPath: () => {
      this.$.pathShown = !this.$.pathShown;
    },
  };

  /** @type {import('./studio-tabs-model.js').StudioTab[]} */
  #tabs = [];

  /**
   * @param {Parameters<typeof addMenuOf>[0]} sessions
   * @param {string} activeId
   */
  setTabs(sessions, activeId) {
    this.#tabs = studioTabs(sessions, activeId);
    let [home, ...rest] = this.#tabs;
    if (!home) return;
    this.ref.tabs.setTabs(rest.map(({ id, name, icon }) => ({
      id,
      name,
      icon,
    })), activeId, {
      homeId: home.id,
      homeLabel: home.name,
      homeIcon: home.icon,
    });
    this.$.path = this.#tabs.find((tab) => tab.active)?.folder ?? '';
    this.#fillMenu(addMenuOf(sessions));
    this.#mark();
    // The project tabs render their items on the next frame when their list changes length.
    requestAnimationFrame(() => this.#mark());
  }

  get tabs() {
    return this.#tabs;
  }

  /** The kind, folder and unsaved state on each rendered tab: tooltip, accessible description and dot. */
  #mark() {
    for (let tab of this.#tabs) {
      let element = this.ref.tabs.querySelector(`[data-tab-id="${CSS.escape(tab.id)}"]`);
      if (!element) continue;
      element.toggleAttribute('data-dirty', tab.dirty);
      element.title = `${tab.name} (${STUDIO_TEXT.kinds[tab.kind]}, ${tab.technical})\n${tab.folder}`;
      if (tab.dirty) element.setAttribute('aria-description', STUDIO_TEXT.unsavedTab);
      else element.removeAttribute('aria-description');
    }
  }

  /**
   * @param {ReturnType<typeof addMenuOf>} menu
   */
  #fillMenu({ create, open }) {
    let groups = [];
    if (create.length) {
      groups.push(menuGroup(STUDIO_TEXT.newGroup, create.map(({ id, name }) => ({
        icon: 'add_photo_alternate',
        text: STUDIO_TEXT.newSceneIn(name),
        onSelect: () => this.dispatchEvent(studioEvent('studio-new-scene', {
          id,
        })),
      }))));
    }
    groups.push(menuGroup(STUDIO_TEXT.openGroup, open.map(({ id, name, icon }) => ({
      icon,
      text: name,
      onSelect: () => this.dispatchEvent(studioEvent('studio-tab-select', {
        id,
      })),
    }))));
    this.ref.menu.replaceChildren(...groups);
  }

  renderCallback() {
    let tabs = this.ref.tabs;
    tabs.addEventListener('project-tabs-select', (event) => {
      event.stopPropagation();
      this.dispatchEvent(studioEvent('studio-tab-select', {
        id: /** @type {CustomEvent} */ (event).detail.id,
      }));
    });
    tabs.addEventListener('project-tabs-home', (event) => {
      event.stopPropagation();
      this.dispatchEvent(studioEvent('studio-tab-select', {
        id: this.#tabs[0]?.id,
      }));
    });
    this.sub('pathShown', (shown) => {
      this.$.pathTitle = shown ? STUDIO_TEXT.hidePath : STUDIO_TEXT.showPath;
    });
  }
}

RoblaStudioTabs.template = html`
  <div class="strip">
    <project-tabs ref="tabs" hide-add aria-label="${STUDIO_TEXT.tabs}"></project-tabs>
    <sn-dropdown>
      <sn-button slot="trigger" size="sm" variant="icon" title="${STUDIO_TEXT.addMenu}" aria-label="${STUDIO_TEXT.addMenu}">
        <span class="material-symbols-outlined">add</span>
      </sn-button>
      <sn-menu ref="menu" aria-label="${STUDIO_TEXT.addMenu}"></sn-menu>
    </sn-dropdown>
    <sn-button size="sm" variant="icon" ${{onclick: 'onPath', '@title': 'pathTitle', '@aria-label': 'pathTitle', pressed: 'pathShown'}}>
      <span class="material-symbols-outlined">folder_open</span>
    </sn-button>
  </div>
  <p class="path" ${{'@hidden': '!pathShown', '@title': 'path'}}>{{path}}</p>
`;

RoblaStudioTabs.rootStyles = css`
  robla-studio-tabs {
    display: block;
    min-width: 0;

    & .strip {
      display: flex;
      align-items: center;
      min-width: 0;

      & project-tabs {
        flex: 1;
        min-width: 0;
      }

      & sn-dropdown,
      & > sn-button {
        flex: none;
      }
    }

    & [data-tab-id][data-dirty]::after {
      content: '';
      flex: none;
      width: var(--sn-space-sm);
      height: var(--sn-space-sm);
      margin-inline-start: var(--sn-space-xs);
      border-radius: 50%;
      background: var(--sn-sys-accent);
    }

    & .path {
      margin: 0;
      padding: var(--sn-space-xs) var(--sn-space-lg);
      overflow: hidden;
      color: var(--sn-sys-on-surface-dim);
      font-family: var(--sn-font-mono);
      font-size: var(--sn-text-xs);
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }
`;

RoblaStudioTabs.reg('robla-studio-tabs');
