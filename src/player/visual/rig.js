import { presenterCharacterPlacement, resolvePresenterCharacter } from './rig-character.js';
import { createRigPerch } from './rig-perch.js';
import { createRigFace } from './rig-face.js';
import { createRigCloud } from './rig-cloud.js';
import { createRigSpeech } from './rig-speech.js';
import { createRigArms } from './rig-arms.js';
import { createRigFlight } from './rig-flight.js';
import { attachRigDrag } from './rig-drag.js';
import { createRigTrace } from './rig-trace.js';

// The presenter body: a character that flies over the page with a claw hose on each side. It exposes the same surface
// as `createPresenterHose` so the cursor can use it as a drop-in replacement. The arms take turns: the body settles on
// the side of the target opposite the arm that reaches for it. What the body looks like and how it moves comes from its
// character (`rig-character.js`; the Robla Robot by default); this module flies it.
const EVENT_DISTANCE_PX = 260;
// Fallback only (lost events): the gesture's own end retracts the arm. The claw
// legitimately waits still at the start of a selection before the frame appears,
// so the wait must be longer than any authored hold.
const IDLE_RETRACT_MS = 3000;
// The end of a gesture retracts the arm after this grace: when the next cue starts
// within it, the arm stays out instead of being drawn in and thrown out again.
const RETIRE_GRACE_MS = 800;
const SPEECH_HOLD_MS = 1400;
// The narration clock counts as running while its position moved within this long;
// between two scenes it stands still while the next sound loads.
const CLOCK_STALL_MS = 180;

// `onTrace(type, data)` is an optional diagnostics sink (`rig-trace.js`). `character` is a character id or definition.
export default function createPresenterRig(overlay, resolvePlayer, {
  avatarSrc = '', onTrace = null, speechClock = null, mask: maskName, onMaskChange = null,
  isPaused = null, subtitles = true, isWaiting = null, captionsFromClock = false, onPlay = null,
  resolveBodyScale = () => 1, localCoordinates = false, character: characterOption,
} = {}) {
  let character = resolvePresenterCharacter(characterOption);
  let placement = presenterCharacterPlacement(character);
  let {
    radius,
    extent,
  } = placement;
  let { motion } = character;
  // Cloud, beads and eye travel are drawn for the reference body of 30 px and follow the character's radius.
  let unit = radius / 30;
  const bodySize = () => {
    const size = resolveBodyScale();
    return Number.isFinite(size) && size > 0 ? size : 1;
  };
  // The speech cloud is the subtitles: it hides on pause and can be switched off.
  let subtitlesOn = subtitles !== false;
  let { trace, frame: traceFrame } = createRigTrace(onTrace);
  let doc = overlay.ownerDocument;
  let win = doc.defaultView;
  let media = typeof win.matchMedia === 'function'
    ? win.matchMedia('(prefers-reduced-motion: reduce)')
    : { matches: false };
  let now = () => win.performance.now();
  // The body stays inside the layer it is drawn in: a host can end that layer above its own controls (a lesson panel),
  // and the body then keeps clear of them. Without a shorter layer the whole window is the room.
  let viewport = () => {
    let layerHeight = overlay?.getBoundingClientRect?.().height || 0;
    return {
      width: win.innerWidth || doc.documentElement.clientWidth,
      height: layerHeight > 0 ? Math.min(layerHeight, win.innerHeight || Infinity) : (win.innerHeight || doc.documentElement.clientHeight),
    };
  };
  let state = {
    pos: null,
    goal: null,
    aim: null,
    scale: 0,
    docked: true,
    /** Sent to its rest point by `setAway`: gestures do not move it. */
    away: false,
    disposed: false,
    active: null,
    cursorPoint: null,
    clawShown: null,
    clawSlow: null,
    hintPoint: null,
    plan: null,
    free: {
      index: -1,
      phase: 'idle',
      claw: null,
      anchor: null,
    },
    gripClosed: false,
    drag: null,
    pinned: false,
    outward: {
      x: 0.9,
      y: -0.4,
    },
    centroid: null,
    perchSign: 1,
    reachNow: motion.reach,
    selectionSide: -1,
    // Idle hover offset of the drawn body, which parked claws share.
    hover: {
      x: 0,
      y: 0,
    },
    lastGrabAt: -1e9,
    speechNow: null,
  };
  let parts = character.look.build(doc, {
    avatarSrc,
    radius,
  });
  let { body, photo } = parts;
  let perch = createRigPerch({ doc, win, overlay, resolvePlayer, viewport, placement, bodySize, state });
  // While the lesson waits for the learner (the visor is up by then) a timer counts how long the robot has waited.
  // While the show is paused the face shows a play sign instead; with `onPlay` a click on the robot calls it.
  let face = createRigFace({ parts, character, eyePoint: placement.eye, unit, media, state, trace, focusZones: perch.focusZones }, {
    maskName,
    onMaskChange,
    isPaused,
    isWaiting,
    onPlay,
  });
  overlay.appendChild(body);
  let cloud = createRigCloud({ doc, overlay, placement, unit, media, state, viewport, bodySize, focusZones: perch.focusZones });
  // The cloud replaces the player's own caption: it is removed from the layout
  // for as long as the rig exists (the words stay in the DOM for readSpeech).
  let captionStyle = doc.createElement('style');
  captionStyle.textContent = 'chat-show-player .chat-show-caption{display:none !important}';
  (doc.head || doc.documentElement).appendChild(captionStyle);
  let arms = createRigArms({ overlay, parts, character, radius, media, state, viewport, now, localCoordinates, resolveBodyScale });
  let fly = createRigFlight({ state, character, collision: placement.collision, media, perch, viewport, bodySize, startFreeArm: arms.startFreeArm });
  let speech = createRigSpeech({ doc, parts, character, radius, unit, media, state, cloud, visorDown: face.visorDown }, {
    captionsFromClock,
  });
  let lastMoveAt = 0;
  let retireDueAt = 0;
  let frame = 0;
  let last = 0;
  let clockWatch = { pos: -1, movedAt: 0 };

  let restPoint = () => {
    let rect = resolvePlayer()?.getBoundingClientRect();
    return rect?.width > 0 && rect?.height > 0
      ? { x: rect.left, y: rect.top + rect.height / 2 }
      : null;
  };
  // Beside the player, not on it: the body would otherwise sit over the transport buttons.
  let besidePlayer = (rest) => ({ x: Math.max(extent.left + 12, rest.x - extent.right - 18), y: rest.y });

  // The arm that takes the next event: arms alternate, and the body trails
  // the claw on the side that arm reaches from.
  let startEvent = (point, index) => {
    if (state.free.phase !== 'idle') arms.releaseFree();
    // `via` names the callers, so a surprising event point can be traced back to its gesture.
    trace('start-event', {
      arm: index, x: point.x, y: point.y,
      via: String(new Error().stack || '').split('\n').slice(2, 6).map((line) => line.trim().replace(/^at\s+/, '').split(' (')[0]).join(' < '),
    });
    state.centroid = { ...point };
    state.hintPoint = null;
    state.pinned = false;
    // Start from where the body already is relative to the target (biased
    // slightly upward), so a new event never sends the body across it.
    let { pos } = state;
    let from = pos && Math.hypot(pos.x - point.x, pos.y - point.y) > 1
      ? { x: pos.x - point.x, y: pos.y - point.y }
      : (index === 0 ? { x: 0.9, y: -0.4 } : { x: -0.9, y: -0.4 });
    let length = Math.hypot(from.x, from.y);
    let outward = { x: from.x / length, y: from.y / length - 0.25 };
    length = Math.hypot(outward.x, outward.y);
    state.outward = { x: outward.x / length, y: outward.y / length };
    state.perchSign = 1;
    // An arm that is still drawing in takes the new event: it follows the cursor again at once
    // (otherwise its claw would stay behind until it had finished retracting).
    arms.retiring.delete(index);
    if (state.cursorPoint) arms.setActive(index);
    else state.active = index;
  };

  // Draw the active arm back into the body; the body keeps hovering.
  let retireActive = () => {
    if (state.active === null) return;
    let index = state.active;
    trace('retire-arm', { arm: index, selection: Boolean(perch.selectionRect()) });
    arms.retire(index);
    state.active = null;
    state.cursorPoint = null;
    state.clawShown = null;
    state.hintPoint = null;
    state.gripClosed = false;
    ensureLoop();
  };

  let undock = (point) => {
    state.docked = false;
    state.pos = state.pos || { ...(restPoint() || point), vx: 0, vy: 0 };
    if (!state.goal) state.goal = { x: state.pos.x, y: state.pos.y };
  };

  // A new event plans its perch, takes its arm and sends the free arm to push off.
  let beginEvent = (point, rect) => {
    state.plan = perch.choosePlan(point, rect);
    startEvent(point, state.plan.workArm);
    arms.startFreeArm();
  };

  let step = (time) => {
    frame = 0;
    if (state.disposed || !state.pos) return;
    let dt = Math.min(Math.max((time - last) / 1000, 0.001), 0.032);
    last = time;
    let { pos } = state;
    let { moving, scaleGoal, tilt, wobble, bob, drift } = fly(time, dt);
    let { scale } = state;
    // Gaze: shift the portrait toward what the arm is reaching for.
    if (state.cursorPoint && !state.docked) {
      let dx = state.cursorPoint.x - pos.x;
      let dy = state.cursorPoint.y - pos.y;
      let length = Math.max(1, Math.hypot(dx, dy));
      photo.style.backgroundPosition =`${50 + dx / length * 9}% ${50 + dy / length * 9}%`;
    }
    body.style.opacity = String(Math.min(1, scale * 1.6));
    body.style.pointerEvents = scale > 0.6 ? 'auto' : 'none';
    body.dataset.rigFree = state.free.phase;
    traceFrame(time, state.free, () => {
      let claw = state.cursorPoint;
      return {
        x: pos.x, y: pos.y, active: state.active, free: state.free.phase, side: state.plan ? state.plan.side : '',
        claw: claw ? { x: claw.x, y: claw.y } : null,
        clawDist: claw ? Math.hypot(claw.x - pos.x, claw.y - pos.y) : null,
        grip: state.gripClosed, selection: Boolean(perch.selectionRect()), docked: state.docked, drag: Boolean(state.drag),
        cloud: cloud.sample(),
      };
    });
    body.dataset.rigSide = state.plan ? state.plan.side : '';
    body.style.transform = `translate(${pos.x + drift}px, ${pos.y + bob}px) rotate(${tilt + wobble}deg) scale(${Math.max(0.02, scale)})`;
    // Subtitles: the cloud speaks the words currently being said.
    let clockRaw = typeof speechClock === 'function' ? speechClock() : null;
    if (clockRaw) {
      if (clockRaw.positionMs !== clockWatch.pos) {
        clockWatch.pos = clockRaw.positionMs;
        clockWatch.movedAt = time;
      }
      state.speechNow = { ...clockRaw, advancing: time - clockWatch.movedAt < CLOCK_STALL_MS };
    } else state.speechNow = null;
    speech.read(time);
    let talking = scale > 0 && time - speech.lastActiveAt() < SPEECH_HOLD_MS;
    face.update(time, dt, talking);
    speech.updateMouth(time, dt, talking);
    character.look.frame?.(parts, {
      time,
      dt,
      speed: Math.hypot(pos.vx, pos.vy),
      talking,
      still: media.matches || state.docked,
    });
    speech.updateBeads(time, dt);
    cloud.place(time, dt, talking && subtitlesOn && !(typeof isPaused === 'function' && isPaused()), { x: pos.x + drift, y: pos.y + bob });
    face.updateTimer(time);
    // An action that ended without a planned return still draws the arm in.
    // (Never while a selection frame is still on screen: the claw that made
    // it stays on it until the show clears the frame.)
    if (retireDueAt && now() >= retireDueAt) {
      retireDueAt = 0;
      retireActive();
    }
    if (state.active !== null && !state.gripClosed && time - lastMoveAt > IDLE_RETRACT_MS && !perch.selectionRect()) retireActive();
    arms.frame(time, dt);
    if (moving || state.free.phase !== 'idle' || arms.retiring.size || state.active !== null || scale !== scaleGoal
      || (!state.docked && !media.matches)) frame = win.requestAnimationFrame(step);
  };
  let ensureLoop = () => {
    if (frame || state.disposed || !state.pos) return;
    last = now();
    frame = win.requestAnimationFrame(step);
  };

  attachRigDrag({ body, edges: perch.edges, state, viewport, now, ensureLoop });

  return {
    // Where the claw is now. While an arm is still drawing in, that is where the next gesture starts
    // from: its approach leaves from the visible claw, not from the stale cursor.
    getPosition() {
      if (state.active !== null) return arms.arms[state.active].getPosition();
      for (const claw of arms.retiring.values()) return { x: claw.x, y: claw.y };
      return null;
    },
    getRestPoint() { return restPoint(); },
    // The cursor announces where the next gesture is headed so the body can
    // fly there while the arm is still extending.
    setTarget(point, rect) {
      if (!point || state.disposed || state.gripClosed || state.away) return;
      undock(point);
      let { plan, centroid } = state;
      let changedArea = rect && plan?.hasBox && ['left', 'top', 'right', 'bottom']
        .some((edge) => Math.abs(rect[edge] - plan.rect[edge]) > 2);
      // A new event far from the current area passes to the other arm; the
      // frames of one illustration stay with the same arm and perch.
      if (state.active === null || !centroid || changedArea
        || Math.hypot(point.x - centroid.x, point.y - centroid.y) > EVENT_DISTANCE_PX) {
        beginEvent(point, rect);
        // The body starts easing toward the hinted perch while the claw is
        // still on its way.
        state.hintPoint = { ...point };
        ensureLoop();
      }
    },
    // The body keeps flying while the claw works: it trails the cursor and
    // slides around the area's perimeter, always on the outer side.
    move(x, y) {
      if (state.disposed || state.away) return;
      retireDueAt = 0;
      let first = state.docked || state.active === null;
      state.cursorPoint = { x, y };
      lastMoveAt = now();
      if (first) {
        undock({ x, y });
        beginEvent({ x, y }, null);
        state.clawShown = { ...state.cursorPoint };
      } else {
        let { centroid } = state;
        centroid.x += (x - centroid.x) * 0.02;
        centroid.y += (y - centroid.y) * 0.02;
        let dx = x - centroid.x;
        let dy = y - centroid.y;
        let length = Math.hypot(dx, dy);
        if (length > 25) {
          let { outward } = state;
          outward = {
            x: outward.x + (dx / length - outward.x) * 0.05,
            y: outward.y + (dy / length - outward.y) * 0.05,
          };
          let norm = Math.hypot(outward.x, outward.y) || 1;
          state.outward = { x: outward.x / norm, y: outward.y / norm };
        }
      }
      if (!state.goal) state.goal = { ...perch.fit({ x, y }) };
      ensureLoop();
    },
    presentClick(x, y, elapsedMs) { if (state.active !== null) arms.arms[state.active].presentClick(x, y, elapsedMs); },
    click(x, y) { if (state.active !== null) arms.arms[state.active].click(x, y); },
    // Every arm: the one that clicked may be retiring by now.
    endClick() { arms.arms.forEach((arm) => arm.endClick()); },
    setGrip(closed) {
      let grabbed = closed === true && !state.gripClosed;
      state.gripClosed = closed === true;
      let { active, cursorPoint, pos } = state;
      if (active !== null) arms.arms[active].setGrip(state.gripClosed);
      // Spider-style: the moment the claw grips, the body is reeled in along
      // the arm and swings past the line like a pendulum before settling.
      if (grabbed && active !== null && cursorPoint && pos && !media.matches) {
        let dx = cursorPoint.x - pos.x;
        let dy = cursorPoint.y - pos.y;
        let length = Math.hypot(dx, dy);
        if (length > motion.holdReach) {
          let side = active === 0 ? 1 : -1;
          pos.vx += dx / length * 130 + (-dy / length) * 55 * side;
          pos.vy += dy / length * 130 + (dx / length) * 55 * side;
          ensureLoop();
        }
      }
    },
    setMask(name) { return face.setMask(name); },
    getMask() { return face.getMask(); },
    // True while no arm is out: a cursor that is only held in place must not throw one.
    isIdle() { return state.active === null; },
    // The presenter is on stage as soon as the show opens: it floats at its rest point with its
    // arms in, instead of appearing only with the first gesture.
    present() {
      let rest = restPoint();
      if (state.disposed || !state.docked || !rest) return;
      state.pos = state.pos || { ...besidePlayer(rest), vx: 0, vy: 0 };
      undock(rest);
      ensureLoop();
    },
    // Away: the arm draws in and the body flies back to its rest point, beside the player, so another performer's
    // marks have the page. Gestures still under way (a scroll finishing) no longer move it until it is back.
    setAway(on) {
      state.away = on === true;
      let rest = restPoint();
      if (!state.away || state.disposed || state.docked || !rest) return;
      retireDueAt = 0;
      retireActive();
      state.plan = null;
      state.aim = null;
      state.hintPoint = null;
      state.goal = besidePlayer(rest);
      ensureLoop();
    },
    setSubtitles(on) { subtitlesOn = on !== false; },
    getSubtitles() { return subtitlesOn; },
    planHomeReturn(from) {
      if (state.active === null || !state.pos) return Object.freeze({ durationMs: 0, destination: null });
      let plan = arms.arms[state.active].planHomeReturn(from);
      return Object.freeze({ durationMs: plan.durationMs, destination: plan.destination });
    },
    // Pause or end of a gesture: the arm retracts but the body stays in the
    // air for as long as the tour is on; only dispose() removes it.
    returnHome() {
      if (state.active !== null) {
        retireDueAt = now() + RETIRE_GRACE_MS;
        ensureLoop();
      }
      return Promise.resolve(Object.freeze({ status: 'home' }));
    },
    whenHome() { return state.active === null ? Promise.resolve(Object.freeze({ status: 'home' })) : arms.arms[state.active].whenHome(); },
    hide() {
      arms.arms.forEach((arm) => { arm.setWave(0); arm.hide(); });
      body.style.opacity = '0';
      cloud.hide();
      state.free.phase = 'idle';
      state.plan = null;
      retireDueAt = 0;
      state.docked = true;
      state.active = null;
      state.cursorPoint = null;
      state.scale = 0;
    },
    dispose() {
      state.disposed = true;
      win.cancelAnimationFrame(frame);
      arms.arms.forEach((arm) => arm.dispose());
      captionStyle.remove();
      cloud.remove();
      body.remove();
    },
  };
}
