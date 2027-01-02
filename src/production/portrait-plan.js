import { planPart } from './production-graph.js';

const breakdown = {
  face: {
    silhouette: 'Complete head, both ears and jaw, no hair on the skin',
    overlap: 'Reveal temples and continue below the chin',
    joints: 'Keep ears on the skull and protect eyelid and lip closures',
    maps: 'Register facial motion to the neutral mask',
    shadows: 'Cast under the jaw onto the neck',
    depth: 'Between collar and fringe',
    framing: 'Keep the far eye and ear attached at both turn limits',
  },
  hair: {
    silhouette: 'Follow the hairstyle and include loose strands, exclude ears',
    overlap: 'Cover temples and nape through the full turn',
    joints: 'Bind roots to the skull and move free ends independently',
    maps: 'Generate root, length and tip response from the approved hair',
    shadows: 'Cast fringe shadow onto forehead and temples',
    depth: 'Separate near and far locks where they cross the ear',
    framing: 'Allow headroom for the full range of motion',
  },
  torso: {
    silhouette: 'Both shoulders, neckline and clothes without the head',
    overlap: 'Continue the neck under the jaw and inside the collar',
    joints: 'Pin the collar seam and shoulders to the body',
    maps: 'Generate cloth response for the actual garment',
    shadows: 'Receive jaw and hair shadows on the moving surface',
    depth: 'Support neck behind chin and collar in front of neck',
    framing: 'Keep both shoulder edges inside the usable portrait',
  },
};

/** Source slots shared by all portrait plans. */
export const PORTRAIT_PARTS = Object.keys(breakdown);
/** Direct dependencies in evaluation order. */
export const PORTRAIT_STEPS = {
  registration: [
    'master',
  ],
  turns: [
    'registration',
    'face',
  ],
  speech: [
    'registration',
    'face',
  ],
  expressions: [
    'registration',
    'face',
  ],
  hairMotion: [
    'hair',
  ],
  clothMotion: [
    'torso',
  ],
  assembly: [
    'turns',
    'speech',
    'expressions',
    'hairMotion',
    'clothMotion',
  ],
  rehearsal: [
    'assembly',
  ],
  comparison: [
    'assembly',
  ],
  tour: [
    'assembly',
  ],
};

/** States allowed for comparison jobs independent of the active rig. */
export const OBSERVATIONS = [
  'queued',
  'running',
  'failed',
  'review',
  'unknown',
];

/** States accepted by a production step receipt. */
export const JOB_STATES = [
  'queued',
  'running',
  'failed',
  'ready',
];

/**
 * @param {object} workspace
 * @returns {object}
 */
export function planPortrait(workspace) {
  let result = workspace;
  for (let slot of PORTRAIT_PARTS) {
    if (result.graph?.[slot]) continue;
    result = planPart(result, {
      slot,
      kind: 'character',
      inputs: [
        {
          role: 'pose',
          slot: 'master',
        },
      ],
      decisions: breakdown[slot],
    });
  }
  return {
    ...result,
    portrait: result.portrait ?? {
      results: {},
    },
  };
}

/**
 * @param {{ portrait?: object, graph?: object }} workspace
 * @returns {void}
 */
export function validatePortrait(workspace) {
  if (workspace.portrait === undefined) return;
  let results = workspace.portrait?.results;
  if (!results || typeof results !== 'object' || Array.isArray(results)
    || PORTRAIT_PARTS.some(slot => !workspace.graph?.[slot])) {
    throw new Error('Incomplete portrait plan');
  }
  let observations = workspace.portrait.observations ?? [];
  if (!Array.isArray(observations) || observations.length > 64
    || observations.some(item => !Object.hasOwn(PORTRAIT_STEPS, item?.step)
      || !OBSERVATIONS.includes(item.state) || !/^[a-f0-9]{64}$/.test(item.input)
      || typeof item.job !== 'string' || !/^[a-z0-9][a-z0-9._/-]{0,179}$/i.test(item.job)
      || !Number.isSafeInteger(item.at) || item.at < 0)) {
    throw new Error('Invalid portrait job observation');
  }
  for (let [
    step,
    item,
  ] of Object.entries(results)) {
    if (!Object.hasOwn(PORTRAIT_STEPS, step) || !JOB_STATES.includes(item?.state)
      || !/^[a-f0-9]{64}$/.test(item.input) || typeof item.note !== 'string'
      || typeof item.job !== 'string' || !/^(?:[a-z0-9][a-z0-9._/-]{0,179})?$/i.test(item.job)
      || !Array.isArray(item.files) || item.files.length > 64
      || (item.state === 'ready') !== Boolean(item.files.length)
      || (item.state !== 'ready' && !item.job.trim())) {
      throw new Error('Invalid portrait record for ' + step);
    }
    for (let file of item.files) {
      if (!validPortraitPath(file?.path) || !/^[a-f0-9]{64}$/.test(file.sha256)) {
        throw new Error('Invalid portrait file for ' + step);
      }
    }
  }
}

/**
 * @param {unknown} path
 * @returns {boolean}
 */
export function validPortraitPath(path) {
  return typeof path === 'string' && path.startsWith('portrait/')
    && path.split('/').every(name => /^[a-z0-9][a-z0-9_.-]*$/i.test(name))
    && /\.(png|webp|jpg|json|bin|mp4|webm|opus|wav)$/i.test(path);
}
