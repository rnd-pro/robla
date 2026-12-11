import { createPanel, createSplit } from 'symbiote-ui/layout/LayoutTree.js';
import { EDITOR_TEXT } from './editor-text.js';

/**
 * The editor's workspaces, as in Blender: one layout preset per kind of work, chosen in the left sidebar. Each names
 * the panels its stages need and their arrangement; `stage` is the stage whose catalog items it shows and `mode` the
 * view it opens the viewport in (when the folder has what that view needs). A person's changes to a workspace's
 * arrangement are kept per workspace; switching workspaces keeps the character folder in front.
 */
export const UI_WORKSPACES = [
  {
    id: 'overview',
    icon: 'dashboard',
    layout: () => createSplit('horizontal',
      createSplit('vertical', createPanel('layers'), createPanel('stages'), 0.62),
      createSplit('horizontal',
        createSplit('vertical', createPanel('viewport'), createPanel('snapshots'), 0.74),
        createSplit('vertical', createPanel('inspector'), createSplit('vertical', createPanel('passport'), createPanel('catalog'), 0.6), 0.5),
        0.64),
      0.26),
  },
  {
    id: 'sources',
    icon: 'photo_library',
    stage: 'S3',
    mode: 'onion',
    layout: () => createSplit('horizontal',
      createPanel('layers'),
      createSplit('horizontal',
        createSplit('vertical', createPanel('viewport'), createPanel('snapshots'), 0.76),
        createSplit('vertical', createPanel('passport'), createPanel('catalog'), 0.62),
        0.64),
      0.26),
  },
  {
    id: 'rig',
    icon: 'accessibility_new',
    stage: 'S4',
    mode: 'live',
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
    stage: 'S7',
    mode: 'assembled',
    layout: () => createSplit('horizontal',
      createSplit('vertical', createPanel('stages'), createPanel('snapshots'), 0.55),
      createSplit('horizontal',
        createPanel('viewport'),
        createSplit('vertical', createPanel('passport'), createPanel('catalog'), 0.66),
        0.6),
      0.26),
  },
  {
    id: 'settings',
    icon: 'settings',
    layout: () => createSplit('horizontal', createPanel('settings'), createPanel('viewport'), 0.32),
  },
].map((workspace) => ({
  ...workspace,
  label: EDITOR_TEXT.workspaces[workspace.id],
}));

const STORAGE_PREFIX = 'robla-avatar-editor:';

export const WORKSPACE_STORAGE = {
  active: `${STORAGE_PREFIX}workspace`,
  /** @param {string} id */
  layout: (id) => `${STORAGE_PREFIX}layout:${id}:v1`,
};

/**
 * @param {string} id
 */
export function findWorkspace(id) {
  return UI_WORKSPACES.find((workspace) => workspace.id === id) ?? null;
}

/**
 * The arrangement a workspace opens with: the person's own if one is kept, else its preset.
 *
 * @param {string} id
 */
export function workspaceLayout(id) {
  let kept = globalThis.localStorage?.getItem(WORKSPACE_STORAGE.layout(id));
  if (kept) {
    try {
      return JSON.parse(kept);
    } catch {
      // A broken entry falls back to the preset.
    }
  }
  return findWorkspace(id)?.layout() ?? UI_WORKSPACES[0].layout();
}
