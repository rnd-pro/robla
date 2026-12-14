/**
 * The packed rig's layers grouped by anatomy for the Studio layer tree: a branch per body part, named for a person
 * (Head, Eyes, Arms...), its layers under it with their technical ids, front first. Each layer can be hidden or shown
 * alone (solo); a group hides or shows all of its layers. Hidden ids are the editor's (`hiddenLayers`); solo is a
 * view of them: every other layer hidden. Pure, for the tree and its tests. Thumbnails need an image column in the
 * symbiote-ui tree (not there yet): `thumb` is set on each layer item for it.
 */

/** The second part of a layer id ("art.<part>...") to the group it belongs to. */
export const ANATOMY = {
  head: 'head',
  skull: 'head',
  face: 'face',
  snout: 'face',
  nose: 'face',
  beak: 'face',
  cheek: 'face',
  brow: 'face',
  eye: 'eyes',
  eyes: 'eyes',
  eyewear: 'eyes',
  lid: 'eyes',
  mouth: 'mouth',
  jaw: 'mouth',
  hair: 'hair',
  ear: 'head',
  torso: 'torso',
  body: 'torso',
  chest: 'torso',
  neck: 'torso',
  arm: 'arm',
  hand: 'hand',
  leg: 'leg',
  foot: 'leg',
  tail: 'tail',
  wing: 'wing',
  prop: 'prop',
  mug: 'prop',
};

/** The order of the groups, top of the body first. */
const GROUP_ORDER = ['head', 'hair', 'face', 'eyes', 'mouth', 'torso', 'arm', 'hand', 'wing', 'leg', 'tail', 'prop', 'effect', 'other'];

/**
 * @param {{ id: string, effect?: unknown }} layer
 */
export function groupOf(layer) {
  if (layer.effect) return 'effect';
  let parts = layer.id.split('.');
  let part = parts[0] === 'art' ? parts[1] : parts[0];
  return ANATOMY[part] ?? 'other';
}

/**
 * Hidden ids that show one layer alone.
 *
 * @param {Array<{ id: string }>} layers
 * @param {string} soloId
 */
export function soloHidden(layers, soloId) {
  return layers.map((layer) => layer.id).filter((id) => id !== soloId);
}

/**
 * Whether the hidden ids show exactly one layer, and which.
 *
 * @param {Array<{ id: string }>} layers
 * @param {string[]} hidden
 */
export function soloOf(layers, hidden) {
  let off = new Set(hidden);
  let shown = layers.filter((layer) => !off.has(layer.id));
  return layers.length > 1 && shown.length === 1 ? shown[0].id : '';
}

/**
 * @typedef {Object} GroupLabels
 * @property {Record<string, string>} groups
 * @property {string} hide
 * @property {string} show
 * @property {string} solo
 * @property {string} unsolo
 */

/**
 * @param {any} avatar the packed avatar.json
 * @param {string[]} hidden
 * @param {GroupLabels} labels
 * @param {(layer: any) => string} [thumbOf] a thumbnail URL for a layer
 */
export function layerGroupItems(avatar, hidden, labels, thumbOf = () => '') {
  let layers = [...(avatar?.layers ?? [])].sort((a, b) => (b.order ?? 0) - (a.order ?? 0));
  let off = new Set(hidden);
  let solo = soloOf(layers, hidden);
  let visibility = (shown) => ({
    id: 'visibility',
    icon: shown ? 'visibility' : 'visibility_off',
    label: shown ? labels.hide : labels.show,
    pressed: shown,
  });
  let groups = new Map();
  for (let layer of layers) {
    let group = groupOf(layer);
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push({
      id: `layer:${layer.id}`,
      label: layer.id,
      icon: layer.effect ? 'auto_awesome' : 'layers',
      thumb: thumbOf(layer),
      muted: off.has(layer.id),
      actions: [
        visibility(!off.has(layer.id)),
        {
          id: 'solo',
          icon: 'filter_center_focus',
          label: solo === layer.id ? labels.unsolo : labels.solo,
          pressed: solo === layer.id,
        },
      ],
    });
  }
  return GROUP_ORDER.filter((group) => groups.has(group)).map((group) => {
    let children = groups.get(group);
    let anyShown = children.some((child) => !child.muted);
    return {
      id: `group:anatomy:${group}`,
      label: labels.groups[group] ?? group,
      icon: 'folder',
      badges: [`${children.length}`],
      muted: !anyShown,
      actions: [visibility(anyShown)],
      children,
    };
  });
}

/**
 * The hidden ids after a tree action: a layer's or a group's visibility, or a layer's solo.
 *
 * @param {any} avatar
 * @param {string[]} hidden
 * @param {string} itemId a `layer:` or `group:anatomy:` id
 * @param {'visibility' | 'solo'} action
 */
export function hiddenAfter(avatar, hidden, itemId, action) {
  let layers = avatar?.layers ?? [];
  let off = new Set(hidden);
  if (itemId.startsWith('group:anatomy:')) {
    let group = itemId.slice('group:anatomy:'.length);
    let members = layers.filter((layer) => groupOf(layer) === group).map((layer) => layer.id);
    let anyShown = members.some((id) => !off.has(id));
    for (let id of members) {
      if (anyShown) off.add(id);
      else off.delete(id);
    }
    return [...off];
  }
  let id = itemId.slice('layer:'.length);
  if (action === 'solo') return soloOf(layers, hidden) === id ? [] : soloHidden(layers, id);
  if (!off.delete(id)) off.add(id);
  return [...off];
}
