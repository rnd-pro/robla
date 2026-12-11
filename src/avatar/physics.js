// Physics of an avatar: chains of point masses (hair strands, ribbons) hanging from an anchor that follows some
// parameters (head yaw moves it, head roll turns it). Each chain is integrated with Verlet at a fixed step and
// writes the angles of its segments into other parameters, which drive warps that bend the strands. Pure: no DOM.

const STEP_MS = 1000 / 60;
const MAX_STEPS = 6;
const DEGREES = 180 / Math.PI;

/**
 * The chain constants a finished avatar may be tuned with: the default the engine uses when a chain leaves one out,
 * and the bounds an override must stay within. Length and direction are geometry, fixed by production. The bounds
 * come from the published avatars (Team Memory workspace/robla/planning/avatar-editor.md, "Tuning bounds"): every
 * published value lies inside, with room to about double the largest one.
 */
export const CHAIN_TUNING = Object.freeze({
  gravity: Object.freeze({
    default: 900,
    min: 0,
    max: 1800,
  }),
  stiffness: Object.freeze({
    default: 40,
    min: 0,
    max: 600,
  }),
  // Without damping a chain never settles.
  damping: Object.freeze({
    default: 0.08,
    min: 0.01,
    max: 0.3,
  }),
  wind: Object.freeze({
    default: 0,
    min: 0,
    max: 80,
  }),
});

function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}

/**
 * @param {any} avatar a valid `robla-avatar-v2` avatar; its `physics` entries are simulated
 * @returns {{
 *   step: (values: Record<string, number>, dtMs: number, held?: { has: (id: string) => boolean }) => Record<string, number>,
 *   reset: () => void,
 * }} `step` reads the inputs from `values` (defaults when missing), advances the simulation by `dtMs` and writes
 *   every output into `values`, except the parameters in `held`. `reset` puts every chain back at rest.
 */
export function createPhysics(avatar) {
  const params = new Map(avatar.parameters.map((p) => [p.id, p]));
  const chains = (avatar.physics ?? []).map((entry) => {
    const c = entry.chain;
    const n = c.segments;
    return {
      inputs: entry.inputs,
      outputs: entry.outputs,
      n,
      length: c.length,
      direction: ((c.direction ?? 0) * Math.PI) / 180,
      gravity: c.gravity ?? CHAIN_TUNING.gravity.default,
      stiffness: c.stiffness ?? CHAIN_TUNING.stiffness.default,
      damping: c.damping ?? CHAIN_TUNING.damping.default,
      wind: c.wind ?? CHAIN_TUNING.wind.default,
      phase: hash(entry.id) * Math.PI * 2,
      xs: new Float64Array(n + 1),
      ys: new Float64Array(n + 1),
      px: new Float64Array(n + 1),
      py: new Float64Array(n + 1),
      ready: false,
    };
  });
  let carry = 0;
  let time = 0;

  const value = (values, id) => {
    const p = params.get(id);
    const v = Number.isFinite(values[id]) ? values[id] : p.default;
    return Math.min(p.max, Math.max(p.min, v));
  };

  function anchor(chain, values) {
    let x = 0;
    let y = 0;
    let angle = 0;
    for (const input of chain.inputs) {
      const v = value(values, input.parameter) * input.weight;
      if (input.type === 'x') x += v;
      else if (input.type === 'y') y += v;
      else angle += (v * Math.PI) / 180;
    }
    const turn = chain.direction + angle;
    // The rest direction of the chain: straight down for direction 0, turned like a bone (clockwise on screen).
    return { x, y, dx: -Math.sin(turn), dy: Math.cos(turn) };
  }

  function place(chain, a) {
    for (let i = 0; i <= chain.n; i += 1) {
      chain.xs[i] = a.x + a.dx * chain.length * i;
      chain.ys[i] = a.y + a.dy * chain.length * i;
    }
    chain.px.set(chain.xs);
    chain.py.set(chain.ys);
    chain.ready = true;
  }

  function integrate(chain, a, t) {
    const h = STEP_MS / 1000;
    const keep = 1 - chain.damping;
    const wind = chain.wind * (Math.sin(1.3 * t + chain.phase) + 0.6 * Math.sin(2.9 * t + 2 * chain.phase));
    chain.xs[0] = a.x;
    chain.ys[0] = a.y;
    for (let i = 1; i <= chain.n; i += 1) {
      const x = chain.xs[i];
      const y = chain.ys[i];
      const tx = chain.xs[i - 1] + a.dx * chain.length;
      const ty = chain.ys[i - 1] + a.dy * chain.length;
      const ax = wind + chain.stiffness * (tx - x);
      const ay = chain.gravity + chain.stiffness * (ty - y);
      chain.xs[i] = x + (x - chain.px[i]) * keep + ax * h * h;
      chain.ys[i] = y + (y - chain.py[i]) * keep + ay * h * h;
      chain.px[i] = x;
      chain.py[i] = y;
    }
    // Keep every segment at its length, from the root outwards.
    for (let i = 1; i <= chain.n; i += 1) {
      const dx = chain.xs[i] - chain.xs[i - 1];
      const dy = chain.ys[i] - chain.ys[i - 1];
      const d = Math.hypot(dx, dy) || 1;
      chain.xs[i] = chain.xs[i - 1] + (dx / d) * chain.length;
      chain.ys[i] = chain.ys[i - 1] + (dy / d) * chain.length;
    }
  }

  function write(chain, a, values, held) {
    for (const output of chain.outputs) {
      if (held?.has(output.parameter)) continue;
      const k = output.segment;
      let raw;
      if (output.type === 'angle') {
        const vx = chain.xs[k + 1] - chain.xs[k];
        const vy = chain.ys[k + 1] - chain.ys[k];
        // Positive when the segment swings to +x of the rest direction.
        raw = Math.atan2(vx * a.dy - vy * a.dx, vx * a.dx + vy * a.dy) * DEGREES;
      } else {
        raw = chain.xs[k + 1] - (a.x + a.dx * chain.length * (k + 1));
      }
      const p = params.get(output.parameter);
      values[output.parameter] = Math.min(p.max, Math.max(p.min, raw * output.scale));
    }
  }

  return {
    step(values, dtMs, held) {
      carry = Math.min(carry + Math.max(0, dtMs), STEP_MS * MAX_STEPS);
      const anchors = chains.map((chain) => anchor(chain, values));
      chains.forEach((chain, i) => {
        if (!chain.ready) place(chain, anchors[i]);
      });
      while (carry >= STEP_MS) {
        carry -= STEP_MS;
        time += STEP_MS / 1000;
        chains.forEach((chain, i) => integrate(chain, anchors[i], time));
      }
      chains.forEach((chain, i) => write(chain, anchors[i], values, held));
      return values;
    },
    reset() {
      carry = 0;
      for (const chain of chains) chain.ready = false;
    },
  };
}
