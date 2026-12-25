// The rules of a scene's cues by kind: the value each kind takes and the turn a `line` cue names. Read by validate.js;
// pure and without imports, like sound-format.js.

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

/** `mood` and `gesture` take a name, `look` two numbers in -1..1 or null, `line` a ShowMD turn. */
const CUE_VALUE = {
  mood: (cue) => (typeof cue.value === 'string' && cue.value ? '' : 'value: a mood cue names a state'),
  gesture: (cue) => (typeof cue.value === 'string' && cue.value ? '' : 'value: a gesture cue names a gesture'),
  look: (cue) => (cue.value === null || (Array.isArray(cue.value) && cue.value.length === 2
    && cue.value.every((part) => finite(part) && part >= -1 && part <= 1))
    ? ''
    : 'value: a look cue is [x, y] in -1..1, or null'),
  line: (cue) => (cue.value === undefined ? '' : 'value: a line cue has no value, only its turn'),
};

/**
 * The cue rules of a scene whose shape is valid.
 *
 * @param {any} doc
 * @returns {string[]}
 */
export function cueErrors(doc) {
  let errors = [];
  (doc.cues ?? []).forEach((cue, index) => {
    let reason = CUE_VALUE[cue.kind]?.(cue);
    if (reason) errors.push(`cues[${index}].${reason}`);
    if (cue.kind === 'line' && !(typeof cue.turn === 'string' && cue.turn)) errors.push(`cues[${index}].turn: a line cue names a ShowMD turn`);
    if (cue.kind !== 'line' && cue.turn !== undefined) errors.push(`cues[${index}].turn: only a line cue names a turn`);
  });
  return errors;
}
