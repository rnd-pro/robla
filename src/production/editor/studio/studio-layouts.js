/**
 * Saved workspace layouts. The editor already keeps, per folder and workspace, the arrangement a person leaves
 * (editor-workspaces.js, `WORKSPACE_STORAGE.layout`). A saved layout is one a person chose to keep for a workspace in
 * every folder: it is what the workspace opens with where nothing was kept, and what "Reset the layout" returns to;
 * without one, the workspace's built-in preset is. Layout trees are symbiote-ui LayoutTree JSON.
 */

const SAVED_PREFIX = 'robla-avatar-editor:studio-layout:';

/**
 * @param {string} workspaceId
 */
export function savedLayoutKey(workspaceId) {
  return `${SAVED_PREFIX}${workspaceId}:v1`;
}

/**
 * @param {Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | undefined} [storage]
 */
export function createLayoutStore(storage = globalThis.localStorage) {
  return {
    /**
     * @param {string} workspaceId
     * @param {any} tree
     */
    save(workspaceId, tree) {
      storage?.setItem(savedLayoutKey(workspaceId), JSON.stringify(tree));
    },

    /**
     * @param {string} workspaceId
     * @returns {any | null}
     */
    read(workspaceId) {
      let text = storage?.getItem(savedLayoutKey(workspaceId));
      if (!text) return null;
      try {
        return JSON.parse(text);
      } catch {
        // A broken entry falls back to the preset.
        return null;
      }
    },

    /**
     * @param {string} workspaceId
     */
    has(workspaceId) {
      return this.read(workspaceId) !== null;
    },

    /**
     * @param {string} workspaceId
     */
    forget(workspaceId) {
      storage?.removeItem(savedLayoutKey(workspaceId));
    },
  };
}

/**
 * The layout a workspace opens with: what was kept for the folder, else the saved one, else the preset.
 *
 * @param {any | null} kept
 * @param {any | null} saved
 * @param {() => any} preset
 */
export function startingLayout(kept, saved, preset) {
  return kept ?? saved ?? preset();
}
