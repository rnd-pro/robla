import { routeAround as routeBodyAround } from './rig-route.js';
import { keepInside } from './rig-perch.js';

// The web has no length limit; only an absurd distance is held back.
const MAX_WEB_PX = 1100;
// The free arm re-grabs when the perch slid this far, after the cooldown.
const REGRAB_PX = 110;
const REGRAB_COOLDOWN_MS = 700;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/**
 * How the presenter's body flies in one frame: it eases its goal toward a perch beside the claw (routed round the
 * selection frame), springs toward the goal, reeled in once the claw has landed, keeps out of the focus, scales in and
 * out, rolls with its acceleration and hovers. The character's motion profile sets every spring, time constant and
 * limit.
 *
 * @param {{ state: any, character: import('./rig-character.js').PresenterCharacter, collision: number,
 *   media: { matches: boolean }, perch: ReturnType<typeof import('./rig-perch.js').createRigPerch>,
 *   viewport: () => { width: number, height: number }, bodySize: () => number, startFreeArm: () => void }} rig
 */
export function createRigFlight({ state, character, collision, media, perch, viewport, bodySize, startFreeArm }) {
  let { motion } = character;
  let reel = 1;
  let clawPrev = null;
  let clawSpeed = 0;
  let roll = { angle: 0, velocity: 0 };
  let prevVelocity = { x: 0, y: 0 };
  /**
   * @param {number} time
   * @param {number} dt
   */
  return (time, dt) => {
    let { pos, goal } = state;
    let moving = false;
    let overFrame = false;
    if (state.cursorPoint && state.active !== null) {
      clawSpeed = clawPrev ? Math.hypot(state.cursorPoint.x - clawPrev.x, state.cursorPoint.y - clawPrev.y) / dt : 0;
      clawPrev = { ...state.cursorPoint };
    } else {
      clawPrev = null;
      clawSpeed = 0;
    }
    let reachGoal = (state.gripClosed && state.active !== null ? motion.holdReach : motion.reach) * bodySize();
    state.reachNow = media.matches ? reachGoal : state.reachNow + (reachGoal - state.reachNow) * (1 - Math.exp(-dt / motion.reachTauS));
    if (goal) {
      // The other performer can own the focus while this robot returns home.
      Object.assign(goal, perch.clearOfSelection(goal, viewport()));
      state.aim = state.aim ? perch.clearOfSelection(state.aim, viewport()) : state.aim;
      let { cursorPoint } = state;
      if (cursorPoint && state.active !== null && !state.docked && !state.drag && !state.pinned) {
        let look = state.hintPoint || cursorPoint;
        if (state.hintPoint && Math.hypot(cursorPoint.x - state.hintPoint.x, cursorPoint.y - state.hintPoint.y) < 60) state.hintPoint = null;
        if (!state.clawSlow) state.clawSlow = { ...look };
        let ease = media.matches ? 1 : 1 - Math.exp(-dt / motion.lookTauS);
        state.clawSlow.x += (look.x - state.clawSlow.x) * ease;
        state.clawSlow.y += (look.y - state.clawSlow.y) * ease;
        state.aim = state.plan
          ? routeBodyAround(pos, perch.planPerch(state.clawSlow), perch.planFrame(), {
            gap: collision + 14, view: viewport(), low: Math.max(...Object.values(perch.edges())),
          })
          : perch.fit(state.clawSlow);
        if (state.plan) {
          state.plan.perch = { x: state.aim.x, y: state.aim.y };
          // The perch slid far (a wide selection, a new side): grab again.
          if (state.free.phase === 'idle' && time - state.lastGrabAt > REGRAB_COOLDOWN_MS
            && Math.hypot(state.aim.x - pos.x, state.aim.y - pos.y) > REGRAB_PX) startFreeArm();
        }
      }
      let { aim, drag, pinned } = state;
      if (aim && !drag && !pinned && !media.matches) {
        let ease = 1 - Math.exp(-dt / motion.aimTauS);
        goal.x += (aim.x - goal.x) * ease;
        goal.y += (aim.y - goal.y) * ease;
      } else if (aim && !drag && !pinned) Object.assign(goal, aim);
      if (media.matches) {
        Object.assign(pos, goal, { vx: 0, vy: 0 });
      } else {
        // A body sitting over the selection frame always hurries out of it.
        let frameRect = state.active !== null && !drag ? perch.selectionRect() : null;
        overFrame = Boolean(frameRect && pos.x > frameRect.left - collision && pos.x < frameRect.right + collision
          && pos.y > frameRect.top - collision && pos.y < frameRect.bottom + collision);
        let { phase } = state.free;
        let landed = overFrame ? true : phase === 'throw' ? false : (phase === 'push' || drag || pinned) ? true
          : state.gripClosed || !state.cursorPoint || state.active === null || clawSpeed < motion.landedSpeedPxS;
        reel += ((landed ? 1 : (state.plan ? motion.plannedWaitPull : motion.waitPull)) - reel) * (1 - Math.exp(-dt / (landed ? 0.35 : 0.12)));
        for (let axis of ['x', 'y']) {
          let velocity = axis === 'x' ? 'vx' : 'vy';
          let spring = drag ? motion.drag.spring : motion.spring;
          pos[velocity] += ((goal[axis] - pos[axis]) * spring.stiffness * (drag ? 1 : reel) - pos[velocity] * spring.damping) * dt;
          pos[axis] += pos[velocity] * dt;
        }
      }
      // The claw lands anywhere and the body is reeled in afterwards.
      if (state.cursorPoint && state.active !== null && !state.docked) {
        let dx = pos.x - state.cursorPoint.x;
        let dy = pos.y - state.cursorPoint.y;
        let distance = Math.hypot(dx, dy);
        if (distance > MAX_WEB_PX) {
          pos.x = state.cursorPoint.x + dx / distance * MAX_WEB_PX;
          pos.y = state.cursorPoint.y + dy / distance * MAX_WEB_PX;
        }
      }
      if (!media.matches) {
        // Cap the flight speed so a far jump stays a glide, not a dash.
        let cap = drag ? motion.drag.maxSpeed : motion.maxSpeed * ((state.free.phase === 'push' || overFrame) ? motion.push.speedBoost : 1);
        let speed = Math.hypot(pos.vx, pos.vy);
        if (speed > cap) {
          pos.vx *= cap / speed;
          pos.vy *= cap / speed;
        }
      }
      // The layer's edges are a wall: a spring that overshoots, or a shove, stops there instead of carrying the drawing
      // off screen.
      let inside = keepInside(pos, viewport(), perch.edges());
      if (inside.x !== pos.x) {
        pos.x = inside.x;
        pos.vx = 0;
      }
      if (inside.y !== pos.y) {
        pos.y = inside.y;
        pos.vy = 0;
      }
      moving = (aim && Math.hypot(aim.x - goal.x, aim.y - goal.y) > 0.4) || Math.hypot(goal.x - pos.x, goal.y - pos.y) > 0.4 || Math.hypot(pos.vx, pos.vy) > 4;
    }
    // Springs and hover must respect the focus even while no arm is active.
    let safePosition = perch.clearOfSelection(pos, viewport());
    if (safePosition.x !== pos.x || safePosition.y !== pos.y) {
      Object.assign(pos, safePosition, { vx: 0, vy: 0 });
    }
    let scaleGoal = state.docked ? 0 : bodySize();
    state.scale = media.matches ? scaleGoal : state.scale + (scaleGoal - state.scale) * (1 - Math.exp(-dt * 12));
    if (Math.abs(scaleGoal - state.scale) < 0.01) state.scale = scaleGoal;
    // Roll: driven by the body's acceleration (inertia swings it against the
    // motion) and by the pull of the working arm, with its own spring and a
    // hard limit, so every move leans into and rocks out of its direction.
    if (media.matches) roll = { angle: 0, velocity: 0 };
    else {
      let { limitDeg, spring } = motion.roll;
      let ax = (pos.vx - prevVelocity.x) / dt;
      let pullSide = state.cursorPoint && state.active !== null ? clamp((state.cursorPoint.x - pos.x) / motion.reach, -1.5, 1.5) * 4 : 0;
      let drive = clamp(-ax * 0.018, -22, 22) + clamp(pos.vx * 0.02, -8, 8) + pullSide;
      roll.velocity += ((drive - roll.angle) * spring.stiffness - roll.velocity * spring.damping) * dt;
      roll.angle = clamp(roll.angle + roll.velocity * dt, -limitDeg, limitDeg);
      if (Math.abs(roll.angle) >= limitDeg) roll.velocity *= 0.5;
    }
    prevVelocity = { x: pos.vx, y: pos.vy };
    let tilt = roll.angle;
    // Idle hover: a slow bob keeps the hovering body alive between gestures.
    let { hover } = motion;
    let still = media.matches || state.docked;
    let bob = still ? 0 : hover.bob.map((wave) => Math.sin(time / wave.period) * wave.amplitude).reduce((sum, value) => sum + value);
    let drift = still ? 0 : Math.cos(time / hover.drift.period) * hover.drift.amplitude;
    state.hover = { x: drift, y: bob };
    let wobble = still ? 0 : Math.sin(time / hover.wobble.period) * hover.wobble.amplitude;
    return {
      moving,
      scaleGoal,
      tilt,
      wobble,
      bob,
      drift,
    };
  };
}
