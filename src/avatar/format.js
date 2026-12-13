// The `robla-avatar-v2` format: a layered 2D avatar as a tree of nodes (bones, warp deformers and turn nodes),
// keyform grids over parameters, textured layers attached to nodes, and physics chains that turn the motion of
// some parameters into others (hair sway), and inner parallax: an offset driven by the motion parameters that moves
// each vertex of a layer by its own weight, so strands and folds shift further than flat areas. A layer may carry a
// procedural `effect` (see effects.js) that the renderer draws in place of its atlas frame. `moods` and `gestures`
// (see moods.js) give the avatar its own faces, greeting and gestures over the engine defaults, and `motion` (see
// motion.js) its own steering and limits. Pure functions: no DOM.

import { validateEffect } from './effects.js';
import { validateGestures, validateMoods } from './moods.js';
import { validateMotion } from './motion.js';
import { MOUTH_MECHANICS } from './mouth-mechanics.js';

import { checkGroove } from './groove.js';

export const AVATAR_SCHEMA_VERSION = 'robla-avatar-v2';
export const BONE_CHANNELS = Object.freeze(['angle', 'x', 'y', 'scaleX', 'scaleY']);
export const BLEND_MODES = Object.freeze(['normal', 'multiply', 'screen', 'add']);
export const PHYSICS_INPUTS = Object.freeze(['x', 'y', 'angle']);
export const PHYSICS_OUTPUTS = Object.freeze(['angle', 'x']);
/** Empty pixels kept between two atlas frames, so a filtered sample never reads a neighbour's colour. */
export const ATLAS_PADDING = 2;
/** A mesh indexes its vertices with 16-bit numbers. */
export const MAX_VERTICES = 65535;

const TOP_KEYS = ['schemaVersion', 'id', 'name', 'canvas', 'head', 'eyeLine', 'atlas', 'absent', 'mouthMechanics', 'parameters', 'nodes', 'layers', 'physics', 'parallax', 'moods', 'gestures', 'motion', 'groove'];
/**
 * Parts a character may not have, and the engine inputs that only move them. The rig follows its master: a part the
 * master does not show is left out and listed in `absent`, so those inputs are not expected.
 */
export const OPTIONAL_PARTS = Object.freeze({
  brows: Object.freeze(['brows.y', 'brows.angle']),
});
const PARALLAX_KEYS = ['id', 'axes', 'keyforms'];
const PHYSICS_KEYS = ['id', 'inputs', 'chain', 'outputs'];
const CHAIN_KEYS = ['segments', 'length', 'direction', 'gravity', 'stiffness', 'damping', 'wind'];
const PARAMETER_KEYS = ['id', 'min', 'max', 'default', 'keys'];
const NODE_KEYS = {
  bone: ['id', 'type', 'parent', 'pivot', 'axes', 'keyforms'],
  warp: ['id', 'type', 'parent', 'rect', 'grid', 'axes', 'keyforms'],
  turn: ['id', 'type', 'parent', 'center', 'radius', 'depth', 'yaw', 'pitch', 'angle'],
};
const LAYER_KEYS = ['id', 'parent', 'order', 'orderSwitch', 'blend', 'mesh', 'rect', 'frames', 'frameSwitch', 'opacity', 'bind', 'clip', 'parallax', 'effect'];

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const isPositiveInt = (value) => Number.isInteger(value) && value > 0;
const isSizedAtlas = (image) => typeof image?.file === 'string' && isPositiveInt(image.width)
  && isPositiveInt(image.height) && isNumber(image.density) && image.density > 0;
const isPair = (value) => Array.isArray(value) && value.length === 2 && value.every(isNumber);
const isRect = (value) => Array.isArray(value) && value.length === 4 && value.every(isNumber) && value[2] > 0 && value[3] > 0;

/** The values a parameter takes at its keyforms: its declared `keys`, or its two ends. */
export function parameterKeys(parameter) {
  return parameter.keys ?? [parameter.min, parameter.max];
}

/** How many keyforms a grid over `axes` has: the product of their key counts (one when there are no axes). */
export function keyformCount(axes, parametersById) {
  return axes.reduce((count, id) => count * parameterKeys(parametersById.get(id)).length, 1);
}

function unknownKeys(object, allowed, label, warnings) {
  for (const key of Object.keys(object)) {
    if (!allowed.includes(key)) warnings.push(`${label}: unknown key "${key}" is ignored`);
  }
}

function checkKeyforms(entity, width, label, parametersById, errors) {
  const axes = entity.axes ?? [];
  if (!Array.isArray(axes) || axes.some((id) => !parametersById.has(id)) || new Set(axes).size !== axes.length) {
    errors.push(`${label}: axes must be distinct, known parameters`);
    return;
  }
  if (!Array.isArray(entity.keyforms)) {
    errors.push(`${label}: keyforms must be an array`);
    return;
  }
  const count = keyformCount(axes, parametersById);
  if (entity.keyforms.length !== count) {
    errors.push(`${label}: expected ${count} keyforms for its axes, got ${entity.keyforms.length}`);
    return;
  }
  entity.keyforms.forEach((keyform, index) => {
    if (!(Array.isArray(keyform) && keyform.length === width && keyform.every(isNumber))) {
      errors.push(`${label}: keyform ${index} needs ${width} numbers`);
    }
  });
}

function checkPhysics(physics, parameters, errors, warnings) {
  if (!Array.isArray(physics)) {
    errors.push('physics must be an array');
    return;
  }
  const ids = new Set();
  const outputs = new Map();
  for (const entry of physics) {
    const label = `physics "${entry?.id}"`;
    if (typeof entry?.id !== 'string' || !entry.id || ids.has(entry.id)) {
      errors.push(`${label}: needs a unique id`);
      continue;
    }
    ids.add(entry.id);
    unknownKeys(entry, PHYSICS_KEYS, label, warnings);
    const chain = entry.chain ?? {};
    unknownKeys(chain, CHAIN_KEYS, `${label} chain`, warnings);
    if (!isPositiveInt(chain.segments)) errors.push(`${label}: chain.segments must be a positive integer`);
    if (!(isNumber(chain.length) && chain.length > 0)) errors.push(`${label}: chain.length must be positive`);
    for (const key of ['direction', 'gravity', 'stiffness', 'wind']) {
      if (chain[key] !== undefined && !isNumber(chain[key])) errors.push(`${label}: chain.${key} must be a number`);
    }
    if (chain.damping !== undefined && !(isNumber(chain.damping) && chain.damping >= 0 && chain.damping < 1)) {
      errors.push(`${label}: chain.damping must lie in [0, 1)`);
    }
    const inputs = Array.isArray(entry.inputs) ? entry.inputs : [];
    if (!Array.isArray(entry.inputs)) errors.push(`${label}: inputs must be an array`);
    for (const input of inputs) {
      if (!parameters.has(input?.parameter) || !PHYSICS_INPUTS.includes(input.type) || !isNumber(input.weight)) {
        errors.push(`${label}: an input needs a known parameter, a type (${PHYSICS_INPUTS.join(', ')}) and a weight`);
      }
    }
    if (!(Array.isArray(entry.outputs) && entry.outputs.length)) {
      errors.push(`${label}: outputs must be a non-empty array`);
      continue;
    }
    for (const output of entry.outputs) {
      const valid = parameters.has(output?.parameter) && PHYSICS_OUTPUTS.includes(output.type) && isNumber(output.scale)
        && Number.isInteger(output.segment) && output.segment >= 0 && output.segment < (chain.segments ?? 0);
      if (!valid) {
        errors.push(`${label}: an output needs a known parameter, a type (${PHYSICS_OUTPUTS.join(', ')}), a scale and a segment of the chain`);
        continue;
      }
      if (outputs.has(output.parameter)) errors.push(`${label}: parameter "${output.parameter}" is already written by physics "${outputs.get(output.parameter)}"`);
      outputs.set(output.parameter, entry.id);
      if (inputs.some((input) => input.parameter === output.parameter)) errors.push(`${label}: "${output.parameter}" is both an input and an output`);
    }
  }
}

function checkParallax(entries, parameters, errors, warnings) {
  const ids = new Set();
  if (!Array.isArray(entries)) {
    errors.push('parallax must be an array');
    return ids;
  }
  for (const entry of entries) {
    const label = `parallax "${entry?.id}"`;
    if (typeof entry?.id !== 'string' || !entry.id || ids.has(entry.id)) {
      errors.push(`${label}: needs a unique id`);
      continue;
    }
    ids.add(entry.id);
    unknownKeys(entry, PARALLAX_KEYS, label, warnings);
    checkKeyforms(entry, 2, label, parameters, errors);
  }
  return ids;
}

/**
 * Checks an avatar before it is drawn. Errors make the avatar unusable; warnings name ignored keys and atlas gaps.
 *
 * @param {any} avatar parsed `avatar.json`
 * @returns {{ valid: boolean, errors: string[], warnings: string[] }}
 */
export function validateAvatar(avatar) {
  const errors = [];
  const warnings = [];
  const result = () => ({ valid: errors.length === 0, errors, warnings });
  if (!avatar || typeof avatar !== 'object' || Array.isArray(avatar)) {
    errors.push('avatar must be an object');
    return result();
  }
  unknownKeys(avatar, TOP_KEYS, 'avatar', warnings);
  if (avatar.schemaVersion !== AVATAR_SCHEMA_VERSION) errors.push(`schemaVersion must be "${AVATAR_SCHEMA_VERSION}"`);
  if (!(isPositiveInt(avatar.canvas?.width) && isPositiveInt(avatar.canvas?.height))) errors.push('canvas needs a positive integer width and height');
  if (avatar.head !== undefined && !isRect(avatar.head)) errors.push('head needs [x, y, width, height] in canvas units with positive dimensions');
  if (avatar.eyeLine !== undefined && (!isRect(avatar.head) || !isNumber(avatar.eyeLine)
    || avatar.eyeLine <= avatar.head[1] || avatar.eyeLine >= avatar.head[1] + avatar.head[3])) {
    errors.push('eyeLine needs a y coordinate strictly inside the head rectangle');
  }
  const { atlas } = avatar;
  if (!(typeof atlas?.file === 'string' && isPositiveInt(atlas.width) && isPositiveInt(atlas.height))) errors.push('atlas needs a file and a positive integer width and height');
  if (atlas?.variants !== undefined && !(Array.isArray(atlas.variants) && [atlas, ...atlas.variants].every(isSizedAtlas))) {
    errors.push('atlas variants need a file, a positive integer width and height and a positive density, and so does the atlas');
  }
  if (avatar.absent !== undefined && !(Array.isArray(avatar.absent) && avatar.absent.every((part) => Object.hasOwn(OPTIONAL_PARTS, part)))) {
    errors.push(`absent lists parts the character does not have, of ${Object.keys(OPTIONAL_PARTS).join(', ')}`);
  }
  if (avatar.mouthMechanics !== undefined && !Object.hasOwn(MOUTH_MECHANICS, avatar.mouthMechanics)) {
    errors.push(`mouthMechanics is one of ${Object.keys(MOUTH_MECHANICS).join(', ')}`);
  }
  if (avatar.groove !== undefined) errors.push(...checkGroove(avatar.groove));
  for (const key of ['parameters', 'nodes', 'layers']) {
    if (!Array.isArray(avatar[key])) errors.push(`${key} must be an array`);
  }
  if (errors.length) return result();

  const parameters = new Map();
  for (const parameter of avatar.parameters) {
    const label = `parameter "${parameter?.id}"`;
    if (typeof parameter?.id !== 'string' || !parameter.id) {
      errors.push('every parameter needs an id');
      continue;
    }
    unknownKeys(parameter, PARAMETER_KEYS, label, warnings);
    if (parameters.has(parameter.id)) {
      errors.push(`${label}: duplicate id`);
      continue;
    }
    parameters.set(parameter.id, parameter);
    if (!(isNumber(parameter.min) && isNumber(parameter.max) && parameter.min < parameter.max)) errors.push(`${label}: needs min < max`);
    if (!(isNumber(parameter.default) && parameter.default >= parameter.min && parameter.default <= parameter.max)) {
      errors.push(`${label}: default must lie between min and max`);
    }
    if (parameter.keys !== undefined) {
      const { keys } = parameter;
      const rising = Array.isArray(keys) && keys.length > 0 && keys.every(isNumber) && keys.every((key, i) => i === 0 || key > keys[i - 1]);
      if (!rising || keys[0] < parameter.min || keys.at(-1) > parameter.max) errors.push(`${label}: keys must rise inside [min, max]`);
    }
  }

  const ids = new Set();
  const claim = (id, label) => {
    if (typeof id !== 'string' || !id) {
      errors.push(`${label}: needs an id`);
      return false;
    }
    if (ids.has(id)) {
      errors.push(`${label} "${id}": duplicate id`);
      return false;
    }
    ids.add(id);
    return true;
  };

  const nodes = new Map();
  for (const node of avatar.nodes) {
    if (!claim(node?.id, 'node')) continue;
    if (!Object.hasOwn(NODE_KEYS, node.type)) {
      errors.push(`node "${node.id}": type must be "bone", "warp" or "turn"`);
      continue;
    }
    unknownKeys(node, NODE_KEYS[node.type], `node "${node.id}"`, warnings);
    nodes.set(node.id, node);
  }
  for (const node of nodes.values()) {
    const label = `node "${node.id}"`;
    if (node.parent != null && !nodes.has(node.parent)) errors.push(`${label}: unknown parent "${node.parent}"`);
    const seen = new Set();
    for (let id = node.id; id != null && nodes.has(id); id = nodes.get(id).parent) {
      if (seen.has(id)) {
        errors.push(`${label}: parent cycle`);
        break;
      }
      seen.add(id);
    }
    let width = 0;
    if (node.type === 'turn') {
      if (!isPair(node.center)) errors.push(`${label}: center must be [x, y]`);
      if (!(isPair(node.radius) && node.radius[0] > 0 && node.radius[1] > 0)) errors.push(`${label}: radius must be two positive numbers`);
      if (!isNumber(node.depth ?? 0)) errors.push(`${label}: depth must be a number`);
      if (!isPair(node.angle)) errors.push(`${label}: angle must be [yaw degrees, pitch degrees]`);
      for (const key of ['yaw', 'pitch']) {
        if (node[key] != null && !parameters.has(node[key])) errors.push(`${label}: ${key} names an unknown parameter`);
      }
    } else if (node.type === 'bone') {
      if (!isPair(node.pivot)) errors.push(`${label}: pivot must be [x, y]`);
      width = BONE_CHANNELS.length;
    } else {
      if (!isRect(node.rect)) errors.push(`${label}: rect must be [x, y, width, height]`);
      if (!(isPositiveInt(node.grid?.cols) && isPositiveInt(node.grid?.rows))) errors.push(`${label}: grid needs positive integer cols and rows`);
      else width = 2 * (node.grid.cols + 1) * (node.grid.rows + 1);
    }
    if (width) checkKeyforms(node, width, label, parameters, errors);
  }

  const parallax = avatar.parallax === undefined ? new Set() : checkParallax(avatar.parallax, parameters, errors, warnings);
  const layers = new Map();
  for (const layer of avatar.layers) {
    if (claim(layer?.id, 'layer')) layers.set(layer.id, layer);
  }
  const frames = [];
  for (const layer of layers.values()) {
    const label = `layer "${layer.id}"`;
    unknownKeys(layer, LAYER_KEYS, label, warnings);
    if (!nodes.has(layer.parent)) errors.push(`${label}: parent must name a node`);
    if (!isNumber(layer.order)) errors.push(`${label}: order must be a number`);
    if (layer.blend !== undefined && !BLEND_MODES.includes(layer.blend)) errors.push(`${label}: blend must be one of ${BLEND_MODES.join(', ')}`);
    let vertexCount = 0;
    if (layer.mesh?.grid) {
      const { cols, rows } = layer.mesh.grid;
      if (!(isPositiveInt(cols) && isPositiveInt(rows))) errors.push(`${label}: grid mesh needs positive integer cols and rows`);
      else vertexCount = (cols + 1) * (rows + 1);
      if (!isRect(layer.rect)) errors.push(`${label}: a grid mesh needs rect`);
    } else if (Array.isArray(layer.mesh?.vertices) && Array.isArray(layer.mesh?.triangles)) {
      const { vertices, triangles } = layer.mesh;
      vertexCount = vertices.length;
      if (!vertices.every((v) => Array.isArray(v) && v.length === 4 && v.every(isNumber))) errors.push(`${label}: vertices must be [x, y, u, v]`);
      if (!triangles.every((t) => Array.isArray(t) && t.length === 3 && t.every((i) => Number.isInteger(i) && i >= 0 && i < vertices.length))) {
        errors.push(`${label}: triangles must index existing vertices`);
      }
    } else {
      errors.push(`${label}: mesh needs a grid, or vertices and triangles`);
    }
    if (vertexCount > MAX_VERTICES) errors.push(`${label}: more than ${MAX_VERTICES} vertices`);
    if (layer.parallax !== undefined) {
      const { id, weights } = layer.parallax ?? {};
      if (!parallax.has(id)) errors.push(`${label}: parallax.id must name a parallax entry`);
      const valid = Array.isArray(weights) && weights.length === vertexCount && weights.every((w) => isNumber(w) && w >= 0 && w <= 1);
      if (!valid) errors.push(`${label}: parallax.weights needs a weight in 0..1 for each of its ${vertexCount} vertices`);
    }
    const layerFrames = layer.frames ?? {};
    if (!layerFrames.default) errors.push(`${label}: needs a "default" frame`);
    for (const [name, rect] of Object.entries(layerFrames)) {
      const inside = isRect(rect) && rect[0] >= 0 && rect[1] >= 0 && rect[0] + rect[2] <= atlas.width && rect[1] + rect[3] <= atlas.height;
      if (!inside) errors.push(`${label}: frame "${name}" must lie inside the atlas`);
      else frames.push({ rect, label: `${label} frame "${name}"` });
    }
    if (layer.frameSwitch) {
      const { parameter, steps } = layer.frameSwitch;
      if (!parameters.has(parameter)) errors.push(`${label}: frameSwitch names an unknown parameter`);
      const valid = Array.isArray(steps)
        && steps.every((step) => Array.isArray(step) && isNumber(step[0]) && layerFrames[step[1]])
        && steps.every((step, i) => i === 0 || step[0] > steps[i - 1][0]);
      if (!valid) errors.push(`${label}: frameSwitch steps must be [value, frame] with rising values and known frames`);
    }
    if (layer.orderSwitch) {
      const { parameter, steps } = layer.orderSwitch;
      if (!parameters.has(parameter)) errors.push(`${label}: orderSwitch names an unknown parameter`);
      const valid = Array.isArray(steps) && steps.length > 0
        && steps.every((step) => Array.isArray(step) && step.length === 2 && step.every(isNumber))
        && steps.every((step, i) => i === 0 || step[0] > steps[i - 1][0]);
      if (!valid) errors.push(`${label}: orderSwitch steps must be [value, order] with rising values`);
    }
    if (layer.opacity) checkKeyforms(layer.opacity, 1, `${label} opacity`, parameters, errors);
    if (layer.bind !== undefined) {
      // a share is one weight for the whole layer or one weight in 0..1 per vertex; every vertex needs some share
      const share = (weight) => (Array.isArray(weight)
        ? weight.length === vertexCount && weight.every((w) => isNumber(w) && w >= 0 && w <= 1)
        : isNumber(weight) && weight > 0);
      const valid = Array.isArray(layer.bind) && layer.bind.length > 0 && layer.bind.every((pair) => Array.isArray(pair) && nodes.has(pair[0]) && share(pair[1]));
      if (!valid) errors.push(`${label}: bind needs [node, weight] pairs: a positive weight, or a weight in 0..1 for each of its ${vertexCount} vertices`);
      else {
        const covered = (i) => layer.bind.some(([, weight]) => (Array.isArray(weight) ? weight[i] > 0 : true));
        for (let i = 0; i < vertexCount; i += 1) {
          if (!covered(i)) { errors.push(`${label}: bind leaves vertex ${i} with no weight`); break; }
        }
      }
    }
    if (layer.effect !== undefined) {
      const checked = validateEffect(layer.effect, `${label} effect`);
      errors.push(...checked.errors);
      warnings.push(...checked.warnings);
    }
    if (layer.clip != null) {
      const mask = layers.get(layer.clip);
      if (!mask || layer.clip === layer.id) errors.push(`${label}: clip must name another layer`);
      else if (mask.clip != null) errors.push(`${label}: a clipping layer cannot itself be clipped`);
    }
  }

  if (avatar.physics !== undefined) checkPhysics(avatar.physics, parameters, errors, warnings);
  if (avatar.moods !== undefined) validateMoods(avatar.moods, errors);
  if (avatar.gestures !== undefined) validateGestures(avatar.gestures, errors, parameters);
  if (avatar.motion !== undefined) validateMotion(avatar.motion, errors);

  // Frames are packed with a gap; two different frames that touch or overlap would bleed into each other.
  const unique = new Map();
  for (const frame of frames) {
    const key = frame.rect.join(',');
    if (!unique.has(key)) unique.set(key, frame);
  }
  const list = [...unique.values()];
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      const [a, b] = [list[i], list[j]];
      const [ax, ay, aw, ah] = a.rect;
      const [bx, by, bw, bh] = b.rect;
      if (ax < bx + bw && bx < ax + aw && ay < by + bh && by < ay + ah) {
        errors.push(`atlas frames overlap: ${a.label} and ${b.label}`);
      } else if (ax < bx + bw + ATLAS_PADDING && bx < ax + aw + ATLAS_PADDING && ay < by + bh + ATLAS_PADDING && by < ay + ah + ATLAS_PADDING) {
        warnings.push(`atlas frames are closer than ${ATLAS_PADDING}px: ${a.label} and ${b.label}`);
      }
    }
  }
  return result();
}
