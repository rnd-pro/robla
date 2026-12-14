/**
 * The Studio tab strip's view of the open folders: one tab per character or scene folder the editor serves, named for
 * a person (the scene title or avatar name, else the folder name made readable), with its type icon, its folder for
 * the tooltip and path line, and whether it has unsaved changes. Pure, so the strip and its tests share it.
 */

/** The type icon of each kind of tab (Material Symbols). */
export const TAB_ICONS = {
  character: 'face',
  scene: 'landscape',
};

/** Folder name prefixes that only say what kind of folder it is. */
const KIND_PREFIXES = /^(avatar|character|scene)[-_]+/u;

/**
 * A folder or id made readable: "avatar-clay-crow" -> "Clay crow", "walk_clay-forest" -> "Walk clay forest".
 *
 * @param {string} name
 */
export function readableName(name) {
  let words = String(name ?? '').replace(KIND_PREFIXES, '').split(/[-_.\s]+/u).filter(Boolean);
  if (!words.length) return String(name ?? '');
  let text = words.join(' ');
  return text[0].toUpperCase() + text.slice(1);
}

/**
 * @typedef {Object} TabSource
 * @property {string} id
 * @property {'character' | 'scene'} [kind]
 * @property {string} folder
 * @property {{ name: string, dirty?: boolean, doc?: any, title?: string }} state the session state; a scene's doc
 *   gives its title, a character's `title` the packed avatar's title when the host knows it
 */

/**
 * @typedef {Object} StudioTab
 * @property {string} id
 * @property {'character' | 'scene'} kind
 * @property {string} name the friendly name
 * @property {string} technical the folder name, shown with the path
 * @property {string} icon
 * @property {string} folder
 * @property {boolean} dirty
 * @property {boolean} active
 */

/**
 * @param {TabSource} session
 */
export function friendlyName(session) {
  let titled = session.kind === 'scene' ? session.state.doc?.title : session.state.title;
  return titled?.trim() || readableName(session.state.name);
}

/**
 * @param {TabSource[]} sessions the character tabs first, then the scene tabs, as the editor lists them
 * @param {string} [activeId]
 * @returns {StudioTab[]}
 */
export function studioTabs(sessions, activeId = '') {
  return sessions.map((session) => {
    let kind = session.kind ?? 'character';
    return {
      id: session.id,
      kind,
      name: friendlyName(session),
      technical: session.state.name,
      icon: TAB_ICONS[kind],
      folder: session.folder,
      dirty: Boolean(session.state.dirty),
      active: session.id === activeId,
    };
  });
}

/**
 * What the + menu offers: a new scene in each served scene folder without one (the only folders `scene.create`
 * writes), and every open tab to switch to. The editor serves a fixed set of folders, so nothing else can be opened.
 *
 * @param {Array<TabSource & { hasScene?: boolean, writable?: boolean }>} sessions
 * @returns {{ create: Array<{ id: string, name: string }>, open: StudioTab[] }}
 */
export function addMenuOf(sessions) {
  return {
    create: sessions
      .filter((session) => session.kind === 'scene' && !session.hasScene && session.writable)
      .map((session) => ({
        id: session.id,
        name: friendlyName(session),
      })),
    open: studioTabs(sessions),
  };
}
