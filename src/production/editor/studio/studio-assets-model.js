/**
 * The cards of the Studio asset grid for the scene in front, from what the Scene workspace already reads: the
 * registered assets of the document (plates), the images of layers/ it does not register yet (`scene.assets`), and
 * the packed avatars on offer (`scene.avatars`). Only local files the editor serves: nothing remote, and a kind or
 * origin with no card is not offered as a filter. Pure, for the grid and its tests.
 */

/** The kinds in the order the filter shows them. */
export const ASSET_KINDS = ['plate', 'file', 'avatar'];

/** The MIME type of a dragged card: `{ kind, id }` as JSON, for the stage to drop. */
export const ASSET_DRAG_TYPE = 'application/x-robla-asset';

/**
 * @typedef {Object} AssetCard
 * @property {string} key unique among the cards
 * @property {'plate' | 'file' | 'avatar'} kind
 * @property {string} id the asset id, the file path or the avatar id the action takes
 * @property {string} title
 * @property {string} detail
 * @property {string} thumb an image URL, empty for an icon card
 * @property {string} icon
 * @property {string} origin an asset origin, empty when it has none
 * @property {number} uses how many layers show it
 * @property {'place' | 'register' | 'add'} action
 * @property {any} [source] the avatar entry an `add` needs
 */

/**
 * @param {string} base the scene folder's files URL (with a trailing slash)
 * @param {string} path
 */
function fileUrl(base, path) {
  return base ? `${base}${path.split('/').map(encodeURIComponent).join('/')}` : '';
}

/**
 * The smallest variant of an asset for its thumbnail.
 *
 * @param {any} asset
 */
function thumbSrc(asset) {
  let variants = [...(asset.variants ?? [])].sort((a, b) => (a.width ?? Infinity) - (b.width ?? Infinity));
  return variants[0]?.src ?? asset.src;
}

/**
 * @param {{ doc: any, files?: any[], avatars?: any[], filesUrl?: string }} scene the scene session state
 * @param {(entry: any) => string} [avatarDetail] where an avatar comes from, in words
 * @returns {AssetCard[]}
 */
export function assetCards({ doc, files = [], avatars = [], filesUrl = '' }, avatarDetail = () => '') {
  if (!doc) return [];
  let plates = doc.assets.map((asset) => ({
    key: `plate:${asset.id}`,
    kind: /** @type {const} */ ('plate'),
    id: asset.id,
    title: asset.id,
    detail: `${asset.width}x${asset.height}`,
    thumb: fileUrl(filesUrl, thumbSrc(asset)),
    icon: 'image',
    origin: asset.origin ?? '',
    uses: doc.layers.filter((layer) => layer.asset === asset.id).length,
    action: /** @type {const} */ ('place'),
  }));
  let loose = files.filter((file) => !file.asset).map((file) => ({
    key: `file:${file.file}`,
    kind: /** @type {const} */ ('file'),
    id: file.file,
    title: file.file.split('/').at(-1),
    detail: `${file.width}x${file.height}`,
    thumb: fileUrl(filesUrl, file.file),
    icon: 'draft',
    origin: '',
    uses: 0,
    action: /** @type {const} */ ('register'),
  }));
  // A character's avatar already copied into the scene is offered once, as the scene's.
  let copied = new Set(avatars.filter((entry) => entry.source === 'scene').map((entry) => entry.avatar));
  let people = avatars.filter((entry) => !(entry.source === 'character' && copied.has(entry.avatar))).map((entry) => ({
    key: `avatar:${entry.source}:${entry.avatar}`,
    kind: /** @type {const} */ ('avatar'),
    id: entry.avatar,
    title: entry.title ?? entry.avatar,
    detail: avatarDetail(entry),
    thumb: '',
    icon: 'face',
    origin: '',
    uses: doc.actors.filter((actor) => actor.avatar === entry.avatar).length,
    action: /** @type {const} */ ('add'),
    source: entry,
  }));
  return [...plates, ...loose, ...people];
}

/**
 * @typedef {Object} AssetFilter
 * @property {'all' | 'plate' | 'file' | 'avatar'} [kind]
 * @property {string} [origin] empty for any
 * @property {string} [text] matched against the title, detail and id, case-insensitively
 */

/**
 * @param {AssetCard[]} cards
 * @param {AssetFilter} filter
 */
export function filterCards(cards, { kind = 'all', origin = '', text = '' } = {}) {
  let words = text.trim().toLowerCase().split(/\s+/u).filter(Boolean);
  return cards.filter((card) => (kind === 'all' || card.kind === kind)
    && (!origin || card.origin === origin)
    && words.every((word) => `${card.title} ${card.detail} ${card.id}`.toLowerCase().includes(word)));
}

/**
 * The filters worth offering: the kinds and origins some card has. "All" is offered when there are two kinds or more.
 *
 * @param {AssetCard[]} cards
 */
export function offeredFilters(cards) {
  let kinds = ASSET_KINDS.filter((kind) => cards.some((card) => card.kind === kind));
  return {
    kinds: kinds.length > 1 ? ['all', ...kinds] : kinds,
    origins: [...new Set(cards.map((card) => card.origin).filter(Boolean))].sort(),
  };
}

/**
 * The drag payload of a card, and the card a drop names.
 *
 * @param {AssetCard} card
 */
export function dragPayload(card) {
  return JSON.stringify({
    kind: card.kind,
    id: card.id,
  });
}

/**
 * @param {string} payload
 * @param {AssetCard[]} cards
 */
export function cardOfPayload(payload, cards) {
  try {
    let { kind, id } = JSON.parse(payload);
    return cards.find((card) => card.kind === kind && card.id === id) ?? null;
  } catch {
    return null;
  }
}
