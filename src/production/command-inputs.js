// The inputs of the production commands the editor endpoint and agent tools (WebMCP) offer, as JSON Schema
// (the subset `checkInput` reads: object properties, types, enums, required keys, no other keys). The character
// folder is never an input: the endpoint supplies its own.

import { STAGES } from './catalog.js';
import { STAGE_STATUSES, VARIANT_STATUSES } from './workspace.js';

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
        description: 'A catalog preset id to lock the catalog with, for a folder without a workspace yet.',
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
    },
    required: ['overrides'],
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
});

const TYPES = {
  string: (value) => typeof value === 'string',
  boolean: (value) => typeof value === 'boolean',
  number: (value) => typeof value === 'number' && Number.isFinite(value),
  object: (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value),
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
