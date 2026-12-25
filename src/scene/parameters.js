// The run-time state of a scene's parameters: the values a page sets, eased toward them, and the document fields they
// drive. Pure: no DOM and no timers; the player calls `step` each frame and `write` on a copy of the document.
import { bindingsOf, DEFAULT_EASE_MS } from './parameter-format.js';

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/**
 * @typedef {{ applied: string[], clamped: string[], unknown: string[], rejected: string[] }} ParameterResult
 */

/**
 * @param {any} doc a valid scene; the bound fields are written into this object by `write`, so pass a copy
 * @param {ReturnType<typeof createParameters> | null} [previous] the state of the scene shown before: values of
 *   parameters with the same id and range are kept
 */
export function createParameters(doc, previous = null) {
  let declared = new Map();
  for (let parameter of doc.parameters ?? []) {
    let kept = previous?.declaration(parameter.id);
    let same = kept && kept.min === parameter.min && kept.max === parameter.max;
    let value = same ? kept.goal : parameter.default;
    declared.set(parameter.id, {
      min: parameter.min,
      max: parameter.max,
      easeMs: parameter.easeMs ?? DEFAULT_EASE_MS,
      value,
      goal: value,
    });
  }
  let bindings = bindingsOf(doc);
  let jumped = false;
  let self = {
    /** The declaration and current state of one parameter, or undefined. */
    declaration: (id) => declared.get(id),
    /**
     * Sets goals. Out-of-range numbers are clamped; a non-finite value is rejected; an unknown id is listed and the
     * others still apply. With reduced motion the value jumps to its goal.
     *
     * @param {Record<string, number>} input
     * @param {boolean} [reduced]
     * @returns {ParameterResult}
     */
    set(input, reduced = false) {
      let result = {
        applied: [],
        clamped: [],
        unknown: [],
        rejected: [],
      };
      for (let [id, value] of Object.entries(input ?? {})) {
        let parameter = declared.get(id);
        if (!parameter) result.unknown.push(id);
        else if (typeof value !== 'number' || !Number.isFinite(value)) result.rejected.push(id);
        else {
          let goal = clamp(value, parameter.min, parameter.max);
          if (goal !== value) result.clamped.push(id);
          parameter.goal = goal;
          if (reduced && parameter.value !== goal) {
            parameter.value = goal;
            jumped = true;
          }
          result.applied.push(id);
        }
      }
      return result;
    },
    /**
     * Moves each value toward its goal by an exponential ease with time constant `easeMs`: a value changes by
     * `(goal − value) × (1 − exp(−dt / easeMs))`, so steps add up to the same curve whatever their length.
     *
     * @param {number} dtMs
     * @returns {boolean} true when a value moved, so the document needs `write`
     */
    step(dtMs) {
      let moved = jumped;
      jumped = false;
      for (let parameter of declared.values()) {
        if (parameter.value === parameter.goal) continue;
        let share = parameter.easeMs > 0 ? 1 - Math.exp(-Math.max(0, dtMs) / parameter.easeMs) : 1;
        let next = parameter.value + (parameter.goal - parameter.value) * share;
        if (Math.abs(parameter.goal - next) <= (parameter.max - parameter.min) * 1e-6) next = parameter.goal;
        parameter.value = next;
        moved = true;
      }
      return moved;
    },
    /** The normalised value of a parameter: 0 at its minimum, 1 at its maximum. */
    normalised(id) {
      let parameter = declared.get(id);
      return clamp((parameter.value - parameter.min) / (parameter.max - parameter.min), 0, 1);
    },
    /** The values set now, by id (goals, not the eased values). */
    goals: () => Object.fromEntries([...declared].map(([id, parameter]) => [id, parameter.goal])),
    /** Writes the normalised value of each bound field into the document this state was made for. */
    write() {
      for (let { id, key, holder } of bindings) {
        holder[key] = self.normalised(id);
      }
    },
  };
  return self;
}
