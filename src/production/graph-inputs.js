import { INPUT_ROLES, PART_KINDS } from './production-graph.js';
import { JOB_STATES, OBSERVATIONS, PORTRAIT_STEPS } from './portrait-plan.js';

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
    'portrait.plan': noInput,
    'portrait.status': noInput,
    'portrait.rehearse': {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'JSON array in portrait/ with take, ms, yaw, pitch, roll, open, blink, ' +
            'expression and weight.',
        },
      },
    },
    'portrait.observe': {
      type: 'object',
      properties: {
        step: {
          type: 'string',
          enum: Object.keys(PORTRAIT_STEPS),
        },
        input: text,
        job: text,
        state: {
          type: 'string',
          enum: OBSERVATIONS,
        },
      },
      required: [
        'step',
        'input',
        'job',
        'state',
      ],
    },
    'portrait.record': {
      type: 'object',
      properties: {
        step: {
          type: 'string',
          enum: Object.keys(PORTRAIT_STEPS),
        },
        input: text,
        state: {
          type: 'string',
          enum: JOB_STATES,
        },
        files: {
          type: 'array',
          items: text,
          description: 'Ready results under portrait/. Rehearsal trace first, then optional captures.',
        },
        job: {
          type: 'string',
          description: 'Opaque run id including version. No URL or credentials.',
        },
        note: {
          type: 'string',
          description: 'Observation, required for comparison and tour captures.',
        },
      },
      required: [
        'step',
        'input',
        'state',
      ],
    },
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
