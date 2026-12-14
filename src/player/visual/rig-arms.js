import createPresenterHose from './hose.js';

// Any relocation of at least this much (px) is a grab.
const MOVE_MIN_PX = 14;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/**
 * The presenter's two arms. Arm 0 leaves the left port and reaches left; arm 1 mirrors it. The working arm's claw is
 * always exactly on the cursor; the other arm hangs parked beside the body, draws in after a gesture, or works as the
 * free arm that grabs the canvas behind the body and pushes it toward its perch.
 *
 * @param {{ overlay: HTMLElement, parts: import('./rig-character.js').PresenterCharacterParts,
 *   character: import('./rig-character.js').PresenterCharacter, radius: number, media: { matches: boolean },
 *   state: any, viewport: () => { width: number, height: number }, now: () => number,
 *   localCoordinates: boolean, resolveBodyScale: () => number }} rig `state` holds the rig's motion state
 */
export function createRigArms({ overlay, parts, character, radius, media, state, viewport, now, localCoordinates, resolveBodyScale }) {
  let { motion } = character;
  let { push } = motion;
  // Each hose is anchored on its own port, so a tilted, bobbing body still has its hoses leave exactly from the ports.
  let arms = ['left', 'right'].map((side, index) => {
    const connector = parts.ports[index];
    const anchor = localCoordinates ? {
      getBoundingClientRect() {
        const rect = connector.getBoundingClientRect();
        const layer = overlay.getBoundingClientRect();
        return new DOMRect(rect.left - layer.left, rect.top - layer.top, rect.width, rect.height);
      },
    } : connector;
    let {
      rigid,
      claw,
      hoseWidth,
      hoseDash,
      hoseStyle,
    } = character.arms;
    return createPresenterHose(overlay, () => anchor, {
      side,
      rigid,
      claw,
      hoseWidth,
      hoseDash,
      hoseStyle,
      before: parts.body,
      resolveScale: resolveBodyScale,
    });
  });
  let parked = [true, true];
  let retiring = new Map();

  let armHome = (index) => {
    let { pos, hover, scale } = state;
    let home = character.arms.home;
    let reach = radius * scale;
    return {
      x: pos.x + hover.x + (index === 0 ? -1 : 1) * (reach + home.x),
      y: pos.y + hover.y + home.y * scale,
    };
  };

  let releaseFree = () => {
    let { free } = state;
    if (free.phase === 'idle') return;
    if (free.claw && free.index >= 0) {
      arms[free.index].setGrip(false);
      parked[free.index] = false;
      retiring.set(free.index, { ...free.claw });
    }
    free.phase = 'idle';
  };

  // Locomotion: the free arm throws to a point beyond the perch, grips the
  // space there and the body is reeled along it. Skipped when the body is
  // already near the perch or the anchor would lie across the body.
  let startFreeArm = () => {
    releaseFree();
    let { plan, pos, drag } = state;
    if (!plan || !pos || drag) return;
    let dx = plan.perch.x - pos.x;
    let dy = plan.perch.y - pos.y;
    let dist = Math.hypot(dx, dy);
    if (dist < MOVE_MIN_PX) return;
    let dir = { x: dx / dist, y: dy / dist };
    let index = 1 - plan.workArm;
    let armSign = index === 0 ? -1 : 1;
    // The claw grips behind the travel; the arm can only reach its own side,
    // so when "behind" is across the body it grips above or below on that side.
    let back = { x: -dir.x, y: -dir.y };
    if (back.x * armSign < 0.25) {
      back = { x: armSign * 0.5, y: (back.y || 1) > 0 ? 0.87 : -0.87 };
    }
    let view = viewport();
    let anchor = {
      x: clamp(pos.x + back.x * (radius + push.grabDistPx), 20, view.width - 20),
      y: clamp(pos.y + back.y * (radius + push.grabDistPx), 20, view.height - 20),
    };
    let start = retiring.get(index) || armHome(index);
    retiring.delete(index);
    parked[index] = false;
    state.free = { index, phase: 'throw', claw: { ...start }, anchor, dir, pushAt: 0, at: now() };
    state.lastGrabAt = state.free.at;
    arms[index].setGrip(false);
  };

  let setActive = (index) => {
    if (state.active === index) return;
    let previous = state.active;
    state.active = index;
    arms[index].setGrip(false);
    if (previous !== null) {
      // The retired arm telescopes back into the body on its own clock, so it
      // never trails behind the flying body.
      parked[previous] = false;
      arms[previous].setGrip(false);
      retiring.set(previous, { ...(state.clawShown || state.cursorPoint || armHome(previous)) });
    }
    parked[index] = true;
    state.clawShown = state.cursorPoint ? { ...state.cursorPoint } : null;
  };

  // Draws the active arm back into the body; the body keeps hovering.
  let retire = (index) => {
    parked[index] = false;
    arms[index].setGrip(false);
    retiring.set(index, { ...(state.clawShown || state.cursorPoint || armHome(index)) });
  };

  // The arms for this frame: the working claw on the cursor, the free arm's throw and push, the others parked or
  // drawing in.
  let frame = (time, dt) => {
    let { scale, active, cursorPoint, free, pos } = state;
    // The claw is always exactly on the cursor: timing of every action is the
    // show's; only the body is smoothed.
    if (scale > 0 && active !== null && cursorPoint && !retiring.has(active)) {
      state.clawShown = { ...cursorPoint };
      arms[active].move(state.clawShown.x, state.clawShown.y);
    }
    // Free arm: grab the canvas beside the body, push off it, let go.
    if (free.phase !== 'idle') {
      if (free.phase === 'throw') {
        let follow = media.matches ? 1 : 1 - Math.exp(-dt / push.throwTauS);
        free.claw.x += (free.anchor.x - free.claw.x) * follow;
        free.claw.y += (free.anchor.y - free.claw.y) * follow;
        if (Math.hypot(free.anchor.x - free.claw.x, free.anchor.y - free.claw.y) < 6) {
          free.claw = { ...free.anchor };
          free.phase = 'push';
          free.pushAt = time;
          arms[free.index].setGrip(true);
        }
      } else {
        let age = (time - free.pushAt) / 1000;
        let stretched = Math.hypot(pos.x - free.anchor.x, pos.y - free.anchor.y) > push.releasePx;
        if (age > push.timeS || stretched || state.drag) releaseFree();
        else if (!media.matches) {
          // The shove: strongest at the grip, fading as the arm extends.
          let shove = push.accel * (1 - age / push.timeS) * dt;
          pos.vx += free.dir.x * shove;
          pos.vy += free.dir.y * shove;
        }
      }
    }
    if (scale > 0) {
      arms.forEach((arm, index) => {
        if (free.phase !== 'idle' && index === free.index) {
          arm.setWave(3);
          arm.setHang(false);
          arm.move(free.claw.x, free.claw.y);
          return;
        }
        arm.setWave(index === active && !retiring.has(index) ? 4 : 9);
        arm.setHang(index !== active && !retiring.has(index) && parked[index]);
        let claw = retiring.get(index);
        if (claw) {
          let home = armHome(index);
          let follow = media.matches ? 1 : 1 - Math.exp(-dt / motion.retractTauS);
          claw.x += (home.x - claw.x) * follow;
          claw.y += (home.y - claw.y) * follow;
          if (Math.hypot(home.x - claw.x, home.y - claw.y) < 2) {
            retiring.delete(index);
            parked[index] = true;
          }
          arm.move(claw.x, claw.y);
        } else if (index !== active && parked[index]) arm.move(armHome(index).x, armHome(index).y);
        else arm.refresh();
      });
    }
    if (state.docked && scale === 0) arms.forEach((arm) => { arm.setWave(0); arm.hide(); });
  };

  return {
    arms,
    retiring,
    releaseFree,
    startFreeArm,
    setActive,
    retire,
    frame,
    armHome,
  };
}
