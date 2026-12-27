// The runtime parameters of a `robla-scene-v1` document: named numbers that a page sets while the scene plays, and the
// effect fields each one drives. Shapes and rules, read by effects-format.js and validate.js; pure, without imports.

/** The most parameters a scene declares. */
export const PARAMETER_LIMIT = 24;

/** The ease of a parameter change when its declaration gives none, in ms. */
export const DEFAULT_EASE_MS = 800;

/** Fields a bound target may take a parameter in, by the kind of target. */
const BIND_FIELDS = Object.freeze({
  particles: Object.freeze(['intensity']),
  wind: Object.freeze(['strength']),
  grade: Object.freeze(['strength']),
  lightning: Object.freeze(['intensity']),
  layer: Object.freeze(['opacity']),
  travel: Object.freeze(['at']),
  fog: Object.freeze(['intensity']),
});

/** Shapes in validate.js's `[check, required]` form: a parameter declaration and the `bind` map of a target. */
export const PARAMETER_SHAPES = {
  parameter: {
    id: ['id', true],
    min: ['number', true],
    max: ['number', true],
    default: ['number', true],
    easeMs: ['atLeastZero', false],
  },
  bind: {
    intensity: ['id', false],
    strength: ['id', false],
    opacity: ['id', false],
    at: ['id', false],
  },
};

/**
 * Every object of a document that a parameter can bind, with its kind and path (the path names it in an error).
 *
 * @param {any} doc
 * @returns {{ kind: keyof typeof BIND_FIELDS, path: string, holder: any }[]}
 */
export function targetsOf(doc) {
  let atmosphere = doc.atmosphere ?? {};
  let targets = [];
  let add = (kind, holders, path, indexed) => holders.forEach((holder, index) => {
    targets.push({
      kind,
      path: indexed ? `${path}[${index}]` : path,
      holder,
    });
  });
  add('particles', atmosphere.particles ?? [], 'atmosphere.particles', true);
  add('lightning', atmosphere.lightning ? [atmosphere.lightning] : [], 'atmosphere.lightning', false);
  add('wind', atmosphere.wind ? [atmosphere.wind] : [], 'atmosphere.wind', false);
  add('grade', atmosphere.grade ? [atmosphere.grade] : [], 'atmosphere.grade', false);
  add('fog', atmosphere.fog ?? [], 'atmosphere.fog', true);
  add('layer', doc.layers ?? [], 'layers', true);
  (doc.layers ?? []).forEach((layer, index) => {
    if (layer.travel) targets.push({
      kind: 'travel',
      path: `layers[${index}].travel`,
      holder: layer.travel,
    });
  });
  return targets;
}

/**
 * The bound fields of a document: the parameter id, the field and the object that holds it. The objects are the
 * document's own, so a copy of the document gives copies of them.
 *
 * @param {any} doc
 * @returns {{ id: string, key: string, path: string, holder: any }[]}
 */
export function bindingsOf(doc) {
  return targetsOf(doc).flatMap(({ path, holder }) => Object.entries(holder.bind ?? {})
    .map(([key, id]) => ({
      id,
      key,
      path,
      holder,
    })));
}

/**
 * The parameter rules of a document whose shape is valid: declarations, and bind targets that take the field and
 * name a declared parameter.
 *
 * @param {any} doc
 * @returns {string[]}
 */
export function parameterErrors(doc) {
  let errors = [];
  let parameters = doc.parameters ?? [];
  if (parameters.length > PARAMETER_LIMIT) errors.push(`parameters: at most ${PARAMETER_LIMIT}`);
  let ids = new Set();
  parameters.forEach((parameter, index) => {
    let at = `parameters[${index}]`;
    if (ids.has(parameter.id)) errors.push(`${at}.id: duplicate "${parameter.id}"`);
    ids.add(parameter.id);
    if (parameter.min >= parameter.max) errors.push(`${at}: min must be below max`);
    else if (parameter.default < parameter.min || parameter.default > parameter.max) {
      errors.push(`${at}.default: must be in min..max`);
    }
  });
  for (let { kind, path, holder } of targetsOf(doc)) {
    for (let [key, id] of Object.entries(holder.bind ?? {})) {
      if (!BIND_FIELDS[kind].includes(key)) errors.push(`${path}.bind.${key}: not a field of ${kind}`);
      else if (!ids.has(id)) errors.push(`${path}.bind.${key}: no parameter "${id}"`);
    }
  }
  return errors;
}
