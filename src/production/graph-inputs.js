import { INPUT_ROLES, PART_KINDS } from './production-graph.js';

export function graphInputs({ noInput, text, slotVariant }) {
  let connections = (receipt) => ({
    type: 'array',
    items: {
      type: 'object',
      properties: {
        role: {
          type: 'string',
          enum: INPUT_ROLES,
        },
        slot: text,
        ...(receipt ? {
          variant: text,
          sha256: text,
        } : {}),
      },
      required: [
        'role',
        'slot',
        ...(receipt ? ['variant', 'sha256'] : []),
      ],
    },
  });
  return {
    'production.graph': noInput,
    'rehearsal.run': noInput,
    'rehearsal.configure': {
      type: 'object',
      properties: {
        probes: {
          type: 'object',
          description: 'Per layer {support, pins, tips, moving, shadow, contact, cast, minArea, maxDrift, minTravel, maxImpulse, minOpacity, maxShadowDrift}.',
        },
      },
      required: ['probes'],
    },
    'production.prepare': {
      type: 'object',
      properties: { slot: text },
      required: ['slot'],
    },
    'production.plan': {
      type: 'object',
      properties: {
        slot: text,
        kind: {
          type: 'string',
          enum: PART_KINDS,
        },
        inputs: connections(false),
        decisions: {
          type: 'object',
          description: 'Notes for silhouette, overlap, joints, maps, shadows, depth and framing.',
        },
      },
      required: [
        'slot',
        'kind',
        'inputs',
        'decisions',
      ],
    },
    'production.record': {
      type: 'object',
      properties: {
        ...slotVariant,
        inputs: connections(true),
        conversation: text,
        prompt: text,
        sha256: text,
      },
      required: [
        'slot',
        'variant',
        'inputs',
        'conversation',
        'prompt',
        'sha256',
      ],
    },
  };
}
