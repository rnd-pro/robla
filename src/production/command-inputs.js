// The inputs of the production commands the editor endpoint and agent tools (WebMCP) offer, as JSON Schema
// (the subset `checkInput` reads: object properties, types, enums, required keys, no other keys). The character
// folder is never an input: the endpoint supplies its own.

import { SCENE_ASSET_ORIGINS, SCENE_COMPOSITIONS } from '../scene/validate.js';
import { STAGES } from './catalog.js';
import { BASE_INPUT, OPERATION_INPUTS } from './operation-inputs.js';
import { STAGE_STATUSES, VARIANT_STATUSES } from './workspace.js';
import { graphInputs } from './graph-inputs.js';

const text = {
  type: 'string',
  minLength: 1,
};
const slotVariant = {
  slot: {
    ...text,
    description: 'Slot id.',
  },
  variant: {
    ...text,
    description: 'Variant id of that slot.',
  },
};
const noInput = {
  type: 'object',
  properties: {},
};

/** @type {Readonly<Record<string, any>>} */
export const COMMAND_INPUTS = Object.freeze({
  ...graphInputs({
    noInput,
    text,
    slotVariant,
  }),
  'workspace.get': noInput,
  'stage.suggest': noInput,
  'base.report': noInput,
  'issues.list': {
    type: 'object',
    properties: {
      resolved: {
        type: 'boolean',
        description: 'Also list the resolved recorded issues with their resolution.',
      },
    },
  },
  'phrases.list': noInput,
  'issue.add': {
    type: 'object',
    properties: {
      text: {
        ...text,
        description: 'What is wrong or missing, as seen.',
      },
      subject: {
        type: 'string',
        description: 'What it is about: a layer, a slot, a stage or a part.',
      },
    },
    required: ['text'],
  },
  'issue.resolve': {
    type: 'object',
    properties: {
      id: {
        ...text,
        description: 'Issue id from robla_issues_list (iss-...).',
      },
      note: {
        ...text,
        description: 'What was done and how it was checked.',
      },
    },
    required: ['id', 'note'],
  },
  'effect.list': noInput,
  'effect.describe': {
    type: 'object',
    properties: {
      kind: text,
    },
    required: ['kind'],
  },
  'catalog.search': {
    type: 'object',
    properties: {
      text: {
        type: 'string',
      },
      stage: {
        type: 'string',
      },
      kind: {
        type: 'string',
      },
    },
  },
  'catalog.get': {
    type: 'object',
    properties: {
      id: text,
      version: text,
    },
    required: ['id'],
  },
  'snapshot.compare': {
    type: 'object',
    properties: {
      a: text,
      b: text,
    },
    required: ['a', 'b'],
  },
  'overrides.check': {
    type: 'object',
    properties: {
      overrides: {
        type: 'object',
        description: 'A robla-avatar-overrides v1 object; without it, out/overrides.json.',
      },
    },
  },
  'variant.select': {
    type: 'object',
    properties: slotVariant,
    required: ['slot', 'variant'],
  },
  'variant.judge': {
    type: 'object',
    properties: {
      ...slotVariant,
      status: {
        type: 'string',
        enum: VARIANT_STATUSES,
        description: 'accepted, rejected, or candidate to take a judgement back.',
      },
      note: {
        type: 'string',
        description: 'Why: what was looked at and what it showed.',
      },
    },
    required: ['slot', 'variant', 'status'],
  },
  'workspace.inventory': {
    type: 'object',
    properties: {
      id: {
        ...text,
        description: 'The avatar id, for a folder without a workspace yet (default: the folder name).',
      },
      preset: {
        ...text,
        description: 'A catalog preset id to lock the catalog with, for a folder without a workspace yet, such as preset/clay-stop-motion (the preset/ prefix may be left out).',
      },
      sheets: {
        type: 'array',
        description: 'Slot ids that are sprite sheets: kept with the master as parent but not registered on it or held to its canvas size.',
      },
      parents: {
        type: 'object',
        description: 'A layer slot\'s parent slot, by slot id (default: the master).',
      },
    },
  },
  'stage.set': {
    type: 'object',
    properties: {
      stage: {
        type: 'string',
        enum: Object.keys(STAGES),
      },
      status: {
        type: 'string',
        enum: STAGE_STATUSES,
      },
      note: {
        type: 'string',
      },
    },
    required: ['stage', 'status'],
  },
  'check.run': noInput,
  'snapshot.restore': {
    type: 'object',
    properties: {
      id: {
        ...text,
        description: 'Snapshot id.',
      },
    },
    required: ['id'],
  },
  'snapshot.take': {
    type: 'object',
    properties: {
      label: {
        type: 'string',
      },
      pinned: {
        type: 'boolean',
      },
    },
  },
  'snapshot.pin': {
    type: 'object',
    properties: {
      id: {
        ...text,
        description: 'Snapshot id.',
      },
      pinned: {
        type: 'boolean',
      },
    },
    required: ['id', 'pinned'],
  },
  'overrides.save': {
    type: 'object',
    properties: {
      overrides: {
        type: 'object',
        description: 'A robla-avatar-overrides v1 object pinned to out/avatar.json.',
      },
      base: {
        ...BASE_INPUT,
        description: 'The revision of out/overrides.json your overrides are based on, as robla_overrides_get returned it ("none" when there was none). A save on an older revision is refused and kept as a draft to recover.',
      },
    },
    required: ['overrides', 'base'],
  },
  'tour.link': {
    type: 'object',
    properties: {
      scenes: {
        ...text,
        description: 'The tour\'s ShowMD scenes folder (the one with the locale folders), absolute or relative to the character folder.',
      },
      locale: {
        type: 'string',
        description: 'Locale to check, such as en; empty for the tour\'s only locale, or English.',
      },
    },
    required: ['scenes'],
  },
  'tour.unlink': {
    type: 'object',
    properties: {
      scenes: {
        ...text,
        description: 'The scenes folder as the workspace lists it under tours.',
      },
    },
    required: ['scenes'],
  },
  'tour.check': {
    type: 'object',
    properties: {
      scenes: {
        ...text,
        description: 'Check only this linked tour (as the workspace lists it); every linked tour when left out.',
      },
    },
  },
  'decision.waive': {
    type: 'object',
    properties: {
      check: {
        ...text,
        description: 'Check id, such as layer.alpha-noise or check/layer.alpha-noise.',
      },
      scope: {
        ...text,
        description: 'The finding subject it covers (a file, or a tour scene file and line), or "avatar" for every finding of the check.',
      },
      reason: text,
      message: {
        type: 'string',
        description: 'The finding\'s message as the check reported it, recorded with the waiver.',
      },
    },
    required: ['check', 'reason'],
  },
  'decision.grant': {
    type: 'object',
    properties: {
      id: {
        ...text,
        description: 'Id of a proposed waiver.',
      },
    },
    required: ['id'],
  },
  'scene.get': noInput,
  'scene.avatars': noInput,
  'scene.assets': noInput,
  'scene.check': {
    type: 'object',
    properties: {
      uncut: {
        type: 'array',
        items: {
          type: 'string',
        },
        description: 'Actor ids whose avatars have no bottom cut (the page reads the atlas alpha); every other actor is checked as cut.',
      },
    },
  },
  'scene.create': {
    type: 'object',
    properties: {
      id: {
        ...text,
        description: 'Scene id ([a-z0-9-]+); the folder name by default.',
      },
      title: {
        type: 'string',
      },
    },
  },
  'scene.save': {
    type: 'object',
    properties: {
      scene: {
        type: 'object',
        description: 'The whole robla-scene-v1 document, as robla_scene_get returned it with your changes.',
      },
    },
    required: ['scene'],
  },
  'scene.asset.add': {
    type: 'object',
    properties: {
      file: {
        ...text,
        description: 'An unregistered image already in the folder\'s layers/ (as robla_scene_assets lists it).',
      },
      name: {
        ...text,
        description: 'For an upload: the file name to keep it under in layers/ (.png, .webp or .svg).',
      },
      data: {
        ...text,
        description: 'For an upload: the image bytes in base64.',
      },
      id: {
        ...text,
        description: 'Asset id ([a-z0-9-]+); from the file name by default.',
      },
      origin: {
        type: 'string',
        enum: [...SCENE_ASSET_ORIGINS],
        description: 'How the image was made; a placeholder blocks acceptance.',
      },
      note: {
        type: 'string',
        description: 'Provenance in words, without secrets or local paths.',
      },
      variants: {
        type: 'array',
        items: {
          type: 'string',
        },
        description: 'Smaller copies of the image with the same proportions, already in layers/ (paths as robla_scene_assets lists them); the player loads the smallest that is sharp enough.',
      },
    },
    required: ['origin'],
  },
  'scene.poster.save': {
    type: 'object',
    properties: {
      composition: {
        type: 'string',
        enum: [...SCENE_COMPOSITIONS],
        description: 'The composition the poster shows.',
      },
      data: {
        ...text,
        description: 'The poster, a WebP of the composition\'s rest frame, in base64.',
      },
    },
    required: ['composition', 'data'],
  },
  'scene.actor.add': {
    type: 'object',
    properties: {
      character: {
        ...text,
        description: 'A character tab whose packed avatar to copy in (as robla_scene_avatars lists it).',
      },
      avatar: {
        ...text,
        description: 'Or an avatar id already in the folder\'s avatars/.',
      },
      id: {
        ...text,
        description: 'Actor id ([a-z0-9-]+); the avatar id by default.',
      },
    },
  },
  'scene.sounds': noInput,
  'scene.sound.add': {
    type: 'object',
    properties: {
      sound: {
        ...text,
        description: 'A library sound id, as robla_scene_sounds lists them.',
      },
      id: {
        ...text,
        description: 'Source id ([a-z0-9-]+); the sound id by default (with -2, -3 when taken).',
      },
    },
    required: ['sound'],
  },
  'scene.actor.refresh': {
    type: 'object',
    properties: {
      character: {
        ...text,
        description: 'The character tab whose rebuilt packed avatar to copy in again.',
      },
    },
    required: ['character'],
  },
  ...OPERATION_INPUTS,
});

const TYPES = {
  string: (value) => typeof value === 'string',
  boolean: (value) => typeof value === 'boolean',
  number: (value) => typeof value === 'number' && Number.isFinite(value),
  object: (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value),
  array: (value) => Array.isArray(value),
};

/**
 * Why an input does not fit a command's schema: every reason, empty when it fits.
 *
 * @param {string} name
 * @param {unknown} input
 * @returns {string[]}
 */
export function checkInput(name, input) {
  let schema = COMMAND_INPUTS[name];
  if (!schema) return [`${name} takes no input here`];
  if (!TYPES.object(input)) return [`${name}: the input must be an object`];
  let errors = [];
  for (let key of schema.required ?? []) {
    if (input[key] === undefined) errors.push(`${name}: ${key} is required`);
  }
  for (let [key, value] of Object.entries(input)) {
    let property = schema.properties[key];
    if (!property) {
      errors.push(`${name}: unknown input "${key}", known: ${Object.keys(schema.properties).join(', ') || 'none'}`);
      continue;
    }
    if (!TYPES[property.type](value) || (property.minLength && value.length < property.minLength)) {
      errors.push(`${name}: ${key} must be ${property.minLength ? 'a non-empty ' : 'of type '}${property.type}`);
    } else if (property.enum && !property.enum.includes(value)) {
      errors.push(`${name}: ${key} must be one of ${property.enum.join(', ')}`);
    }
  }
  return errors;
}
