import { createPanel, createSplit } from 'symbiote-ui/layout/LayoutTree.js';
import { EDITOR_TEXT } from './editor-text.js';
import { PRODUCTION_TEXT } from './production-text.js';

/**
 * The editor's workspaces, as in Blender: one preset per kind of work, chosen in the left sidebar. Each names the
 * panels its stages need and their arrangement, and its default view: the stage whose catalog items it shows (empty:
 * the first stage not passed) and the viewport's mode and background. Changes a person or an agent makes to either
 * are kept per character folder and workspace (`WORKSPACE_STORAGE`) and come back on return; a reset brings back the
 * defaults. Switching workspaces keeps the character folder in front. The Scene workspace (`kind: 'scene'`) works
 * on the scene folders instead: what is kept for it is kept per scene folder.
 */
export const UI_WORKSPACES = [
  {
    id: 'overview',
    icon: 'dashboard',
    view: {
      stage: '',
      mode: 'onion',
    },
    layout: () => createSplit('horizontal',
      createSplit('vertical', createPanel('layers'), createPanel('stages'), 0.62),
      createSplit('horizontal',
        createSplit('vertical', createPanel('viewport'), createSplit('horizontal', createPanel('snapshots'), createPanel('changes'), 0.5), 0.74),
        createSplit('vertical', createPanel('inspector'), createSplit('vertical', createPanel('passport'), createPanel('catalog'), 0.6), 0.5),
        0.64),
      0.26),
  },
  {
    id: 'production',
    icon: 'schema',
    view: {
      stage: 'S2',
      mode: 'onion',
    },
    layout: () => createSplit('horizontal',
      createPanel('graph'),
      createSplit('horizontal',
        createSplit('vertical', createPanel('viewport'), createPanel('perform'), 0.68),
        createSplit('vertical', createPanel('layers'), createPanel('passport'), 0.52),
        0.73),
      0.28),
  },
  {
    id: 'sources',
    icon: 'photo_library',
    view: {
      stage: 'S3',
      mode: 'onion',
    },
    layout: () => createSplit('horizontal',
      createSplit('vertical', createPanel('layers'), createPanel('import'), 0.6),
      createSplit('horizontal',
        createSplit('vertical', createPanel('viewport'), createPanel('snapshots'), 0.76),
        createSplit('vertical', createPanel('passport'), createPanel('catalog'), 0.62),
        0.64),
      0.26),
  },
  {
    id: 'rig',
    icon: 'accessibility_new',
    view: {
      stage: 'S4',
      mode: 'live',
    },
    layout: () => createSplit('horizontal',
      createPanel('layers'),
      createSplit('horizontal',
        createPanel('viewport'),
        createSplit('vertical', createPanel('inspector'), createPanel('catalog'), 0.7),
        0.6),
      0.26),
  },
  {
    id: 'review',
    icon: 'fact_check',
    view: {
      stage: 'S7',
      mode: 'assembled',
    },
    layout: () => createSplit('horizontal',
      createSplit('vertical', createPanel('stages'), createPanel('quality'), 0.34),
      createSplit('horizontal',
        createSplit('vertical', createPanel('viewport'), createPanel('handoffs'), 0.6),
        createSplit('vertical', createPanel('issues'), createSplit('vertical', createPanel('passport'), createPanel('changes'), 0.5), 0.4),
        0.6),
      0.26),
  },
  {
    id: 'tour',
    icon: 'movie',
    view: {
      stage: 'S8',
      mode: 'live',
    },
    layout: () => createSplit('horizontal',
      createSplit('vertical', createPanel('stages'), createPanel('catalog'), 0.5),
      createSplit('horizontal', createPanel('viewport'), createPanel('tours'), 0.45),
      0.24),
  },
  {
    id: 'perform',
    icon: 'record_voice_over',
    view: {
      stage: 'S5',
      mode: 'live',
    },
    layout: () => createSplit('horizontal',
      createPanel('viewport'),
      createSplit('vertical', createPanel('perform'), createPanel('issues'), 0.5),
      0.6),
  },
  {
    id: 'scene',
    icon: 'landscape',
    kind: 'scene',
    view: {
      stage: '',
      mode: 'onion',
    },
    layout: () => createSplit('horizontal',
      createSplit('vertical', createPanel('scene-layers'), createPanel('scene-assets'), 0.55),
      createSplit('horizontal',
        createSplit('vertical', createPanel('scene-stage'), createPanel('scene-timeline'), 0.68),
        createSplit('vertical', createPanel('scene-inspector'), createPanel('changes'), 0.62),
        0.72),
      0.22),
  },
  {
    id: 'scene-review',
    icon: 'rate_review',
    kind: 'scene',
    view: {
      stage: '',
      mode: 'onion',
    },
    layout: () => createSplit('horizontal',
      createSplit('vertical', createPanel('scene-layers'), createPanel('quality'), 0.4),
      createSplit('horizontal',
        createSplit('vertical', createPanel('scene-stage'), createPanel('scene-timeline'), 0.72),
        createSplit('vertical', createPanel('handoffs'), createPanel('changes'), 0.55),
        0.68),
      0.24),
  },
  {
    id: 'settings',
    icon: 'settings',
    view: {
      stage: '',
      mode: 'onion',
    },
    layout: () => createSplit('horizontal', createPanel('settings'), createPanel('viewport'), 0.32),
  },
].map((workspace) => ({
  kind: 'character',
  ...workspace,
  view: {
    ...workspace.view,
    background: 'checker',
  },
  label: EDITOR_TEXT.workspaces[workspace.id] ?? PRODUCTION_TEXT.workspaces[workspace.id],
}));

const STORAGE_PREFIX = 'robla-avatar-editor:';

/** Local storage keys: the active workspace, and per character folder and workspace its layout and its view. */
export const WORKSPACE_STORAGE = {
  active: `${STORAGE_PREFIX}workspace`,
  /**
   * @param {string} folder
   * @param {string} id
   */
  layout: (folder, id) => `${STORAGE_PREFIX}layout:${id}:${folder}:v3`,
  /**
   * @param {string} folder
   * @param {string} id
   */
  view: (folder, id) => `${STORAGE_PREFIX}view:${id}:${folder}:v2`,
};

/**
 * @param {string} id
 */
export function findWorkspace(id) {
  return UI_WORKSPACES.find((workspace) => workspace.id === id) ?? null;
}

/**
 * @param {string} key
 */
function readKept(key) {
  let kept = globalThis.localStorage?.getItem(key);
  if (!kept) return null;
  try {
    return JSON.parse(kept);
  } catch {
    // A broken entry falls back to the default.
    return null;
  }
}

/**
 * The arrangement a workspace opens with for a folder: the kept one, else its preset.
 *
 * @param {string} folder
 * @param {string} id
 */
export function workspaceLayout(folder, id) {
  return readKept(WORKSPACE_STORAGE.layout(folder, id)) ?? (findWorkspace(id) ?? UI_WORKSPACES[0]).layout();
}

/**
 * The view (stage lens, viewport mode and background) a workspace opens with for a folder: the kept one, else its
 * default.
 *
 * @param {string} folder
 * @param {string} id
 * @param {boolean} [portrait] Whether the current assembly is an interactive portrait
 * @returns {{ stage: string, mode: string, background: string }}
 */
export function workspaceView(folder, id, portrait = false) {
  let fallback = (findWorkspace(id) ?? UI_WORKSPACES[0]).view;
  return {
    ...fallback,
    ...(portrait && (id === 'overview' || [
      'assembled',
      'live',
    ].includes(fallback.mode))
      ? {
        mode: 'portrait',
      } : {}),
    ...readKept(WORKSPACE_STORAGE.view(folder, id)),
  };
}

/**
 * @param {string} folder
 * @param {string} id
 * @param {{ stage: string, mode: string, background: string }} view
 */
export function keepWorkspaceView(folder, id, view) {
  globalThis.localStorage?.setItem(WORKSPACE_STORAGE.view(folder, id), JSON.stringify(view));
}

/**
 * Forget what was kept for a folder's workspace, so it opens with its defaults again.
 *
 * @param {string} folder
 * @param {string} id
 */
export function forgetWorkspace(folder, id) {
  globalThis.localStorage?.removeItem(WORKSPACE_STORAGE.layout(folder, id));
  globalThis.localStorage?.removeItem(WORKSPACE_STORAGE.view(folder, id));
}
