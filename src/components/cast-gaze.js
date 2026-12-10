/** Seconds the lead's head takes to reach its target: on its own lines, and while it waits. */
const SPRING_ACTIVE_S = 0.14;
const SPRING_WAITING_S = 0.2;
/** On its own line a performer turns to the viewer as the line begins and after each phrase, for this long. */
const TO_VIEWER_MS = 1100;
/** Sides it turns to, past the viewer, in turn. */
const SIDES = [-0.6, 0.3];
/** It nods on every third word. */
const NOD = Object.freeze({ everyWords: 3, ms: 220, down: 0.45 });
/** Degrees of device tilt that turn the head all the way. */
const TILT_RANGE = 25;
/** Seconds over which the resting tilt of the device is learned, so only a change of tilt turns the head. */
const TILT_REST_S = 4;
/** Height of the eyes as a share of a place, for an avatar without an `eyeLine`. */
const DEFAULT_FACE = 0.3;

const clamp = (value) => Math.max(-1, Math.min(1, value));

const centreOf = (element) => {
  if (!element?.checkVisibility({ visibilityProperty: true })) return null;
  let box = element.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
};

let phrasePlan = (clock) => {
  let words = clock.words ?? [];
  let ends = words.filter((word) => /[.,!?;:]$/u.test(word.text) && clock.positionMs >= word.endMs);
  let since = ends.length ? clock.positionMs - ends.at(-1).endMs : clock.positionMs;
  let said = words.findLastIndex((word) => clock.positionMs >= word.startMs);
  let nodding = said >= 0 && said % NOD.everyWords === 0 && clock.positionMs - words[said].startMs < NOD.ms;
  return {
    toViewer: since < TO_VIEWER_MS,
    side: SIDES[ends.length % SIDES.length],
    nod: nodding ? NOD.down : 0,
  };
};

/** The device's tilt against its own slowly following rest angle; listened to only while `on` is set. */
let createTilt = () => {
  let tilt = { x: 0, y: 0, goalX: 0, goalY: 0, live: false, on: false };
  let allowed = false;
  let rest = null;
  let at = 0;
  let reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let onTilt = (event) => {
    if (event.gamma == null || event.beta == null) return;
    let now = performance.now();
    let dt = at ? Math.min(0.2, (now - at) / 1000) : 0;
    at = now;
    rest ??= { gamma: event.gamma, beta: event.beta };
    rest.gamma += (event.gamma - rest.gamma) * Math.min(1, dt / TILT_REST_S);
    rest.beta += (event.beta - rest.beta) * Math.min(1, dt / TILT_REST_S);
    tilt.goalX = -clamp((event.gamma - rest.gamma) / TILT_RANGE);
    tilt.goalY = clamp((event.beta - rest.beta) / TILT_RANGE) * 0.6;
    tilt.live = !reduceMotion.matches;
  };
  // iOS asks permission once, from the viewer's first touch.
  let ask = () => {
    globalThis.DeviceOrientationEvent.requestPermission().then((answer) => {
      allowed = answer === 'granted';
    }).catch(() => {});
  };
  let asks = Boolean(globalThis.DeviceOrientationEvent?.requestPermission);
  if (asks) addEventListener('pointerdown', ask, { once: true });
  else allowed = Boolean(globalThis.DeviceOrientationEvent);

  let listen = (on) => {
    if (on === tilt.on || (on && !allowed)) return;
    tilt.on = on;
    if (on) {
      rest = null;
      at = 0;
      addEventListener('deviceorientation', onTilt);
      return;
    }
    removeEventListener('deviceorientation', onTilt);
    Object.assign(tilt, { goalX: 0, goalY: 0, live: false });
  };
  return {
    tilt,
    listen,
    stop() {
      listen(false);
      removeEventListener('pointerdown', ask);
    },
  };
};

/**
 * Steers where the cast looks. The lead looks at its wand's tip or at whoever performs, and on its own lines
 * turns between the viewer and what it shows; the others talk to the viewer on their own lines and otherwise
 * turn to the performer. At rest all follow the pointer, and the lead the device's tilt.
 * @param {Object} options
 * @param {any} options.tour A narrated tour.
 * @param {Record<string, { avatar: any, place?: Element }>} options.members
 *   `avatar` is a `<robla-avatar>`; `place` is where it stands, when the element covers more than that.
 * @param {string} options.lead The member who holds the wand.
 * @param {(turnId: string) => string} options.performerOf The member who has a turn, or `robot`.
 * @param {(turnId: string, name: string) => boolean} options.sings
 * @returns {() => void} Stops it.
 */
export function startCastGaze({ tour, members, lead, performerOf, sings }) {
  let pointer = null;
  let onMove = (event) => {
    pointer = { x: event.clientX, y: event.clientY };
  };
  let onLeave = () => {
    pointer = null;
  };
  addEventListener('pointermove', onMove);
  document.documentElement.addEventListener('pointerleave', onLeave);
  let { tilt, listen, stop: stopTilt } = createTilt();
  let look = { x: 0, y: 0, vx: 0, vy: 0 };
  let placeOf = (name) => members[name].place ?? members[name].avatar;
  let robotPoint = () => centreOf(document.querySelector('.pc-rig-body'));
  let performerPoint = (turnId) => {
    let name = performerOf(turnId);
    return name === 'robot' ? robotPoint() : centreOf(placeOf(name));
  };

  let followLead = (clock, dt) => {
    let { avatar } = members[lead];
    let adapter = avatar.adapter;
    if (!adapter) return;
    let box = placeOf(lead).getBoundingClientRect();
    let turnId = clock?.turnId;
    let own = Boolean(turnId) && sings(turnId, lead);
    let phrase = own ? phrasePlan(clock) : null;
    let watched = pointer;
    if (tour.player.state().playing) {
      let name = turnId ? performerOf(turnId) : null;
      watched = name && name !== lead && name !== 'robot'
        ? centreOf(placeOf(name))
        : centreOf(document.querySelector('[data-wand-tip]')) ?? robotPoint();
    }
    let point = phrase?.toViewer ? null : watched;
    let eyes = avatar.eyeLevel() ?? box.top + box.height * DEFAULT_FACE;
    let seen = point ? {
      x: clamp((point.x - (box.left + box.width / 2)) / (box.width * 0.8)),
      y: clamp((point.y - eyes) / (box.height * 0.6)),
    } : { x: 0, y: 0 };
    let goal = phrase?.toViewer
      ? { x: phrase.side, y: phrase.nod }
      : { x: seen.x, y: seen.y + (phrase?.nod ?? 0) };
    // The head eases on a critically damped spring, so a target that jumps does not snap it; the eyes go
    // straight.
    let spring = 1 / (own ? SPRING_ACTIVE_S : SPRING_WAITING_S);
    for (let axis of ['x', 'y']) {
      let velocity = `v${axis}`;
      look[velocity] += (spring * spring * (goal[axis] - look[axis]) - 2 * spring * look[velocity]) * dt;
      look[axis] += look[velocity] * dt;
    }
    listen(!tour.player.state().playing);
    tilt.x += (tilt.goalX - tilt.x) * Math.min(1, dt * 6);
    tilt.y += (tilt.goalY - tilt.y) * Math.min(1, dt * 6);
    // With nothing to watch the avatar answers the tilt or, without a sensor, drifts on its own.
    let settled = !point && !phrase && Math.hypot(look.x, look.y) < 0.02;
    if (settled && tilt.live) adapter.lookAt(tilt.x, tilt.y);
    else if (settled) adapter.lookAt(null);
    else adapter.lookAt(look.x, look.y, [seen.x, seen.y]);
  };

  let followOther = (name, clock) => {
    let adapter = members[name].avatar.adapter;
    if (!adapter) return;
    if (clock?.turnId && sings(clock.turnId, name)) {
      let phrase = phrasePlan(clock);
      adapter.lookAt(phrase.toViewer ? phrase.side * 0.5 : -phrase.side, phrase.nod);
      return;
    }
    let point = clock ? performerPoint(clock.turnId) : pointer;
    if (!point) {
      adapter.lookAt(null);
      return;
    }
    let box = placeOf(name).getBoundingClientRect();
    adapter.lookAt(clamp((point.x - (box.left + box.width / 2)) / (box.width * 1.5)),
      clamp((point.y - (box.top + box.height / 2)) / box.height));
  };

  let others = Object.keys(members).filter((name) => name !== lead);
  let last = null;
  let frame = requestAnimationFrame(function step(now) {
    let dt = last === null ? 0 : Math.min(0.05, (now - last) / 1000);
    last = now;
    let clock = tour.player.state().playing ? tour.getSpeechClock() : null;
    followLead(clock, dt);
    for (let name of others) followOther(name, clock);
    frame = requestAnimationFrame(step);
  });

  return () => {
    cancelAnimationFrame(frame);
    removeEventListener('pointermove', onMove);
    document.documentElement.removeEventListener('pointerleave', onLeave);
    stopTilt();
  };
}
