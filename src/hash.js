import { createHash } from 'node:crypto';

/**
 * @param {unknown} value
 * @returns {string}
 */
export function canonicalizeJson(value) {
  if (value === undefined) throw new TypeError('Cannot canonicalize undefined.');
  return serializeValue(value);
}

/**
 * @param {string | Uint8Array} input
 * @returns {string}
 */
export function sha256Hex(input) {
  return createHash('sha256').update(input).digest('hex');
}

/**
 * @param {string} prefix
 * @param {unknown} value
 * @returns {string}
 */
export function computePrefixedIntegrity(prefix, value) {
  let digest = createHash('sha256').update(canonicalizeJson(value)).digest('base64');
  return `${prefix}:sha256-${digest}`;
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  let proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function serializeValue(value) {
  if (value === null) return 'null';
  if (typeof value === 'object' && typeof value.toJSON === 'function') {
    return serializeValue(value.toJSON());
  }
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('Cannot canonicalize a non-finite number.');
    return Object.is(value, -0) ? '0' : String(value);
  }
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) {
    let parts = value.map((item) => (item === undefined ? 'null' : serializeValue(item)));
    return `[${parts.join(',')}]`;
  }
  if (isPlainObject(value)) {
    let keys = Object.keys(value)
      .filter((key) => (
        value[key] !== undefined
        && typeof value[key] !== 'function'
        && typeof value[key] !== 'symbol'
      ))
      .sort();
    let parts = keys.map((key) => `${JSON.stringify(key)}:${serializeValue(value[key])}`);
    return `{${parts.join(',')}}`;
  }
  throw new TypeError(`Cannot canonicalize value of type ${typeof value}.`);
}
