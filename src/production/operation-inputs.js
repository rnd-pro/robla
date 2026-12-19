// Inputs of the commands every workspace kind shares (the history) and of the character commands added for
// revision-aware overrides, the waiver decisions and source import, as JSON Schema (see command-inputs.js).

const text = {
  type: 'string',
  minLength: 1,
};
const seq = {
  type: 'number',
  description: 'The history entry\'s seq, as history.list gives it.',
};

const handoffId = {
  ...text,
  description: 'A handoff id (ho-0001), as handoff.list gives it.',
};

/** Revision of a document the caller read; `none` when it did not exist yet. */
export const BASE_INPUT = {
  ...text,
  description: 'The revision the change is based on, as the read returned it ("none" when there was no file yet). A save on an older revision is refused and kept as a draft.',
};

export const OPERATION_INPUTS = {
  'history.list': {
    type: 'object',
    properties: {
      limit: {
        type: 'number',
        description: 'At most this many entries, newest first (default 40).',
      },
      since: {
        type: 'number',
        description: 'Only entries after this seq.',
      },
      ops: {
        type: 'boolean',
        description: 'Include each change\'s operations (paths with values before and after).',
      },
    },
  },
  'history.checkpoint': {
    type: 'object',
    properties: {
      label: {
        ...text,
        description: 'What this point is, such as "rig reviewed with the owner".',
      },
    },
    required: ['label'],
  },
  'history.undo': {
    type: 'object',
    properties: {
      seq,
    },
    required: ['seq'],
  },
  'history.recover': {
    type: 'object',
    properties: {
      seq: {
        ...seq,
        description: 'The refused draft\'s seq (history.list resume.drafts).',
      },
      prefer: {
        type: 'string',
        enum: [
          'theirs',
          'mine',
        ],
        description: 'Where the draft and the saved version changed the same path: keep theirs (default) or take mine.',
      },
    },
    required: ['seq'],
  },
  'history.dismiss': {
    type: 'object',
    properties: {
      seq: {
        ...seq,
        description: 'The refused draft\'s seq.',
      },
    },
    required: ['seq'],
  },
  'overrides.get': {
    type: 'object',
    properties: {},
  },
  'decision.decline': {
    type: 'object',
    properties: {
      id: {
        ...text,
        description: 'Id of a proposed waiver.',
      },
      note: {
        type: 'string',
        description: 'Why it is declined.',
      },
    },
    required: ['id'],
  },
  'source.import': {
    type: 'object',
    properties: {
      role: {
        type: 'string',
        enum: [
          'master',
          'candidate',
          'layer',
          'voice',
        ],
        description: 'What the files are: the master image, a candidate, a layer (one slot per file, or variants of one slot), or recorded voice (index.json, clips, alignments).',
      },
      files: {
        type: 'array',
        description: 'Uploaded files: [{ name, data }] with data in base64; a voice file\'s name may hold its folder (clips/a.opus).',
      },
      path: {
        ...text,
        description: 'Or an absolute local path of a file or folder to copy from; the source is read only, never moved or changed.',
      },
      slot: {
        ...text,
        description: 'For a layer: the slot id (default: the file name).',
      },
      variant: {
        ...text,
        description: 'For a layer whose slot has a file already: the new variant id (layers/<slot>/<variant>.png).',
      },
    },
    required: ['role'],
  },
  'quality.review': {
    type: 'object',
    properties: {},
  },
  'quality.mask': {
    type: 'object',
    properties: {
      slot: text,
      variant: text,
      against: {
        ...text,
        description: 'Another variant of the slot to show as the before (a fix compared with what it replaces).',
      },
      size: {
        type: 'number',
        minimum: 32,
        maximum: 2048,
        description: 'Longest side of the views in pixels (default 320).',
      },
    },
    required: [
      'slot',
      'variant',
    ],
  },
  'handoff.list': {
    type: 'object',
    properties: {
      state: {
        type: 'string',
        enum: [
          'open',
          'responded',
          'accepted',
        ],
      },
    },
  },
  'handoff.frame': {
    type: 'object',
    properties: {
      id: handoffId,
    },
    required: ['id'],
  },
  'handoff.create': {
    type: 'object',
    properties: {
      note: {
        ...text,
        description: 'What is wrong, as the one handing off sees it.',
      },
      target: {
        type: 'object',
        description: 'What it is about: { kind: layer | actor | object | avatar | scene, id, variant? }.',
      },
      revision: {
        type: 'string',
        description: 'The revision of the workspace or scene the canvas showed.',
      },
      point: {
        type: 'object',
        description: 'A marked point { x, y } in `space` units.',
      },
      box: {
        type: 'object',
        description: 'A marked box { x, y, width, height } in `space` units.',
      },
      space: {
        type: 'string',
        description: 'The units of point and box: canvas (the avatar canvas pixels), stage (scene stage units) or frame (pixels of the captured frame).',
      },
      frameSize: {
        type: 'object',
        description: 'The captured frame\'s { width, height } in pixels.',
      },
      timeMs: {
        type: 'number',
        description: 'The time shown: the scene playhead, or the avatar\'s speech clock.',
      },
      pose: {
        type: 'object',
        description: 'The pose shown: the avatar\'s mood, gesture and phrase; a scene\'s actor states at the time.',
      },
      finding: {
        type: 'object',
        description: 'The quality finding handed off, as quality.review gives it: { check, severity, slot, variant } or a scene finding { id, severity, path }.',
      },
      frame: {
        type: 'string',
        description: 'The captured frame as a PNG data URL.',
      },
    },
    required: ['note'],
  },
  'handoff.respond': {
    type: 'object',
    properties: {
      id: handoffId,
      note: {
        ...text,
        description: 'What was done about it.',
      },
      ref: {
        type: 'string',
        description: 'Where to see it: a history entry seq, a variant, a revision.',
      },
    },
    required: [
      'id',
      'note',
    ],
  },
  'handoff.decide': {
    type: 'object',
    properties: {
      id: handoffId,
      verdict: {
        type: 'string',
        enum: [
          'accepted',
          'reopened',
        ],
      },
      note: {
        type: 'string',
      },
    },
    required: [
      'id',
      'verdict',
    ],
  },
};
