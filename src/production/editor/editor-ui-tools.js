import { captureCanvas, tabCapture } from './editor-capture.js';

// WebMCP tools that let an agent see and drive the editor's interface as a person does: choose a workspace or a
// character tab, arrange and size panels, scale the interface and the viewport, inspect elements and their state,
// act on them, and take screenshots. They change only the interface; the workspace files change through the command
// tools (editor-tools.js). An agent acting through the interface is still an agent: writes it causes are sent as the
// agent's, so a person-only command (granting a waiver) is refused for it. A tool's `stages` names the production
// stages it serves; without them it serves every stage.

/** Elements an agent can act on or read state from. */
const INTERACTIVE = [
  'button',
  'a[href]',
  'input',
  'select',
  'textarea',
  'summary',
  '[role="button"]',
  '[role="treeitem"]',
  '[role="tab"]',
  'sn-slider',
  'project-tab-item',
  '.sec-item',
  'robla-avatar',
  'robla-layer-viewport',
].join(', ');

const ATTRIBUTE_STATES = {
  disabled: 'disabled',
  hidden: 'hidden',
  pressed: 'aria-pressed',
  selected: 'aria-selected',
  checked: 'aria-checked',
  expanded: 'aria-expanded',
  active: 'active',
};

/**
 * The shortest selector that finds this element again from the document: its id, or tag names with their position
 * among siblings of the same tag, from the element up until the path is unique.
 *
 * @param {Element} element
 */
export function selectorOf(element) {
  let parts = [];
  for (let node = element; node && node !== document.documentElement; node = node.parentElement) {
    if (node.id) {
      parts.unshift(`#${CSS.escape(node.id)}`);
      break;
    }
    let tag = node.localName;
    let same = node.parentElement ? [...node.parentElement.children].filter((child) => child.localName === tag) : [];
    parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(node) + 1})` : tag);
    if (document.querySelectorAll(parts.join(' > ')).length === 1) break;
  }
  return parts.join(' > ');
}

/**
 * @param {Element} element
 */
function rectOf(element) {
  let { x, y, width, height } = element.getBoundingClientRect();
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  };
}

/**
 * What an agent needs to know about one element: how to find it, what it is called, what it shows and its state.
 *
 * @param {Element} element
 */
export function describeElement(element) {
  let state = {};
  for (let [name, attribute] of Object.entries(ATTRIBUTE_STATES)) {
    let value = element.getAttribute(attribute);
    if (value !== null) state[name] = value === '' ? true : value;
  }
  let field = /** @type {any} */ (element);
  if ('value' in field && typeof field.value !== 'object' && field.value !== '') state.value = String(field.value);
  if (element.localName === 'details' || element.localName === 'summary') state.open = Boolean(element.closest('details')?.open);
  if (element === document.activeElement) state.focused = true;
  return {
    selector: selectorOf(element),
    tag: element.localName,
    role: element.getAttribute('role') ?? '',
    name: element.getAttribute('aria-label') ?? element.getAttribute('title') ?? '',
    text: (element.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 120),
    state,
    rect: rectOf(element),
  };
}

/**
 * @param {Element} element
 */
function shown(element) {
  let { width, height } = element.getBoundingClientRect();
  return width > 0 && height > 0 && !element.closest('[hidden]');
}

/**
 * @param {string} selector
 */
function find(selector) {
  let element = document.querySelector(selector);
  if (!element) throw new Error(`no element matches ${selector}`);
  return element;
}

/**
 * @param {Element} element
 * @param {string} value
 */
function enter(element, value) {
  let field = /** @type {any} */ (element.localName === 'sn-slider' ? element.querySelector('input') : element);
  if (!field || !('value' in field)) throw new Error(`${element.localName} takes no value`);
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.dispatchEvent(new Event('change', { bubbles: true }));
}

/**
 * The editor shell the tools act on (avatar-editor.js).
 *
 * @typedef {object} EditorShell
 * @property {() => object} describe the interface as it is: workspaces, tabs, panels, scales
 * @property {(id: string) => void} selectWorkspace
 * @property {(id: string) => void} selectTab
 * @property {() => void} resetLayout the workspace's preset arrangement again
 * @property {any} layout the panel-layout element
 * @property {(scale: { type?: number, density?: number, viewport?: number }) => object} setScale
 * @property {(panel: { panelId?: string, panelType?: string }) => Element | null} findPanel the panel's layout node
 * @property {() => Promise<HTMLCanvasElement | null>} viewportCanvas the canvas the viewport shows, once drawn
 * @property {(run: () => void) => void} actAsAgent runs an interaction so that the writes it causes are the agent's
 */

/**
 * @param {EditorShell} shell
 */
export function createUiTools(shell) {
  let panelInput = {
    panelId: {
      type: 'string',
      description: 'A panel id from robla_ui_state',
    },
    panelType: {
      type: 'string',
      description: 'A panel type from robla_ui_state (layers, viewport, inspector, passport, stages, snapshots, catalog, tours, perform, issues, settings; in the Scene workspace scene-stage, scene-layers, scene-inspector, scene-assets, scene-timeline)',
    },
  };
  let panelOf = (input) => {
    let panel = shell.findPanel(input);
    if (!panel) throw new Error('no such panel in this workspace');
    return panel;
  };
  return [
    {
      name: 'robla_ui_state',
      description: 'The editor interface as it is now: its workspaces (with their default views) and the active one, the view of the tab in front (stage lens, viewport mode and background), the character tabs, the panels with their ids, types and rectangles (CSS pixels), the splits with their ratios, the interface and viewport scales, the device pixel ratio and whether tab screenshots are allowed.',
      inputSchema: {
        type: 'object',
        properties: {},
      },
      readOnly: true,
      execute: () => shell.describe(),
    },
    {
      name: 'robla_ui_workspace_select',
      description: 'Switch to a workspace (a layout and view for a kind of work), as last left for the character tab in front or with its defaults; the tab stays.',
      inputSchema: {
        type: 'object',
        properties: {
          workspace: {
            type: 'string',
            description: 'A workspace id from robla_ui_state',
          },
        },
        required: ['workspace'],
      },
      execute: ({ workspace }) => {
        shell.selectWorkspace(workspace);
        return shell.describe();
      },
    },
    {
      name: 'robla_ui_tab_select',
      description: 'Bring a character or scene folder\'s tab to the front; the workspace stays, unless the tab is of the other kind: then the workspace last used for that kind comes back.',
      inputSchema: {
        type: 'object',
        properties: {
          tab: {
            type: 'string',
            description: 'A tab id from robla_ui_state',
          },
        },
        required: ['tab'],
      },
      execute: ({ tab }) => {
        shell.selectTab(tab);
        return shell.describe();
      },
    },
    {
      name: 'robla_ui_layout_set',
      description: 'Arrange the panels of the active workspace: resize a split (ratio 0.1..0.9 for its first part), open a panel type beside the layout, close a panel, show one panel full size or back, or reset the workspace to its default layout and view. Arrangement and view are kept per character folder and workspace.',
      inputSchema: {
        type: 'object',
        properties: {
          action: {
            enum: ['resize', 'open', 'close', 'fullscreen', 'reset'],
          },
          splitId: {
            type: 'string',
            description: 'For resize: a split id from robla_ui_state',
          },
          ratio: {
            type: 'number',
            minimum: 0.1,
            maximum: 0.9,
          },
          direction: {
            enum: ['horizontal', 'vertical'],
            description: 'For open: side by side or one over the other',
          },
          ...panelInput,
        },
        required: ['action'],
      },
      execute: (input) => {
        let layout = shell.layout;
        let actions = {
          resize: () => {
            let tree = layout.getLayout();
            let split = findSplit(tree, input.splitId);
            if (!split) throw new Error(`no split ${input.splitId}`);
            split.ratio = Math.min(0.9, Math.max(0.1, Number(input.ratio)));
            layout.setLayout(tree);
          },
          open: () => layout.openPanel(input.panelType, {
            direction: input.direction ?? 'horizontal',
            ratio: input.ratio ?? 0.5,
            reuseExisting: true,
          }),
          close: () => layout.joinPanels(panelOf(input).$.nodeId),
          fullscreen: () => layout.dispatchEvent(new CustomEvent('panel-fullscreen', {
            detail: {
              panelId: panelOf(input).$.nodeId,
            },
          })),
          reset: () => shell.resetLayout(),
        };
        if (!actions[input.action]) throw new Error(`unknown action ${input.action}`);
        actions[input.action]();
        return shell.describe();
      },
    },
    {
      name: 'robla_ui_scale_set',
      description: 'Scale the interface (type 80..130 and density 75..140 percent, the theme\'s own scales) or the viewport (0.25..4, 1 fits the stage; larger scrolls and draws the avatar at a higher resolution).',
      inputSchema: {
        type: 'object',
        properties: {
          type: {
            type: 'number',
            minimum: 80,
            maximum: 130,
          },
          density: {
            type: 'number',
            minimum: 75,
            maximum: 140,
          },
          viewport: {
            type: 'number',
            minimum: 0.25,
            maximum: 4,
          },
        },
      },
      execute: (input) => shell.setScale(input),
    },
    {
      name: 'robla_ui_inspect',
      stages: [
        'S2',
        'S3',
        'S4',
      ],
      description: 'The elements an agent can act on or read, in the page, a panel or under a selector: for each its selector, tag, role, accessible name, text, state (disabled, pressed, selected, expanded, open, value, focused...) and rectangle in CSS pixels. Hidden elements are left out.',
      inputSchema: {
        type: 'object',
        properties: {
          selector: {
            type: 'string',
            description: 'Where to look (a CSS selector); the whole editor by default',
          },
          ...panelInput,
          limit: {
            type: 'number',
            minimum: 1,
            maximum: 400,
          },
        },
      },
      readOnly: true,
      execute: (input) => {
        let scope = input.panelId || input.panelType ? panelOf(input) : find(input.selector ?? 'robla-avatar-editor');
        let elements = [scope, ...scope.querySelectorAll(INTERACTIVE)].filter((element) => element.matches(INTERACTIVE) && shown(element));
        return {
          scope: describeElement(scope),
          elements: elements.slice(0, input.limit ?? 120).map(describeElement),
          total: elements.length,
        };
      },
    },
    {
      name: 'robla_ui_interact',
      description: 'Act on one element as a person would: click it, focus it, enter a value (inputs, selects, sliders) or press a key on it. Returns the element\'s state after. Writes the action causes are sent as the agent\'s.',
      inputSchema: {
        type: 'object',
        properties: {
          selector: {
            type: 'string',
            description: 'From robla_ui_inspect',
          },
          action: {
            enum: ['click', 'focus', 'input', 'key'],
          },
          value: {
            type: 'string',
            description: 'For input',
          },
          key: {
            type: 'string',
            description: 'For key: a KeyboardEvent key, such as Enter, ArrowDown or Escape',
          },
        },
        required: ['selector', 'action'],
      },
      execute: async (input) => {
        let element = /** @type {HTMLElement} */ (find(input.selector));
        let actions = {
          click: () => element.click(),
          focus: () => element.focus(),
          input: () => enter(element, String(input.value ?? '')),
          key: () => {
            for (let type of ['keydown', 'keyup']) {
              element.dispatchEvent(new KeyboardEvent(type, {
                key: input.key,
                bubbles: true,
              }));
            }
          },
        };
        if (!actions[input.action]) throw new Error(`unknown action ${input.action}`);
        shell.actAsAgent(actions[input.action]);
        await new Promise((resolve) => requestAnimationFrame(resolve));
        return element.isConnected ? describeElement(element) : { removed: true };
      },
    },
    {
      name: 'robla_ui_portrait_rehearse',
      description: 'Run 15 graded expression takes on the interactive portrait in front. Return the sampled motion, coverage, joint fit and warnings without writing files.',
      inputSchema: {
        type: 'object',
        properties: {},
      },
      readOnly: true,
      execute: async () => {
        let canvas = await shell.viewportCanvas();
        let preview = canvas?.closest('robla-portrait-preview');
        if (!preview) throw new Error('Open a current portrait in the viewport first');
        return /** @type {import('./portrait-preview.js').RoblaPortraitPreview} */ (preview).rehearse();
      },
    },
    {
      name: 'robla_ui_capture',
      description: 'A PNG screenshot (data URL with its pixel size). target "viewport" reads the viewport canvas itself: a source layer at its full resolution or the avatar as drawn, no permission needed. target "page", "panel", "element" or "region" cuts a frame of this tab at the device\'s resolution; that needs tab capture, which a person allows once in the Settings workspace. For more detail, raise robla_ui_scale_set first.',
      inputSchema: {
        type: 'object',
        properties: {
          target: {
            enum: ['viewport', 'page', 'panel', 'element', 'region'],
          },
          ...panelInput,
          selector: {
            type: 'string',
            description: 'For element',
          },
          rect: {
            type: 'object',
            description: 'For region: x, y, width, height in CSS pixels',
            properties: {
              x: {
                type: 'number',
              },
              y: {
                type: 'number',
              },
              width: {
                type: 'number',
              },
              height: {
                type: 'number',
              },
            },
          },
        },
        required: ['target'],
      },
      readOnly: true,
      execute: async (input) => {
        if (input.target === 'viewport') {
          let canvas = await shell.viewportCanvas();
          if (!canvas) throw new Error('the viewport shows nothing');
          return captureCanvas(canvas);
        }
        let rects = {
          page: () => undefined,
          panel: () => rectOf(panelOf(input)),
          element: () => rectOf(find(input.selector)),
          region: () => input.rect,
        };
        if (!rects[input.target]) throw new Error(`unknown target ${input.target}`);
        return tabCapture.region(rects[input.target]());
      },
    },
  ];
}

/**
 * @param {any} node a layout tree
 * @param {string} id
 * @returns {any}
 */
function findSplit(node, id) {
  if (!node || node.type !== 'split') return null;
  return node.id === id ? node : findSplit(node.first, id) ?? findSplit(node.second, id);
}
