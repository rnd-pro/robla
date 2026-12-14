import { PRESENTER_CLAW } from '../../src/player/visual/hose.js';
import { presenterCharacterPlacement } from '../../src/player/visual/index.js';
import { bodyPose, createPresenterRigDom } from './presenter-rig-dom.js';
import { playPresenterRigScript } from './presenter-rig-script.js';

// Checks every drawn presenter character takes: the fixed script played through every gesture and action, with what
// each frame shows as `kind:value` items; flights and flings to the window's edges and corners; two on one page.

/** The window's edges and corners the edge checks reach for, in a 1280 x 800 window. */
export const EDGE_TARGETS = Object.freeze([
  [4, 4],
  [640, 4],
  [1276, 4],
  [4, 400],
  [1276, 400],
  [4, 796],
  [640, 796],
  [1276, 796],
]);

/** The mouth: the part whose child (the tongue) the rig fades, sized in px every frame (the beads' orbit is not). */
const findMouth = (body) => [...body.querySelectorAll('span')]
  .find((span) => /px$/.test(span.style.height) && span.firstElementChild?.style?.opacity
    && span.firstElementChild.style.willChange !== 'transform');

/**
 * What a frame shows of a character: the shared gestures, actions and face, and its own parts through `own`.
 *
 * @param {HTMLElement} overlay
 * @param {Set<string>} seen
 * @param {import('../../src/player/visual/rig-character.js').PresenterCharacter} character
 * @param {(body: HTMLElement, seen: Set<string>) => void} [own]
 */
function observe(overlay, seen, character, own) {
  let body = overlay.querySelector('.pc-rig-body');
  if (!body) return;
  let visor = body.querySelector('[data-rig-mask]');
  let { roll } = bodyPose(body);
  seen.add(`face:${body.dataset.face || ''}`);
  seen.add(`visor:${visor.getAttribute('data-rig-mask')}`);
  seen.add(`free-arm:${body.dataset.rigFree}`);
  if (body.dataset.rigSide) seen.add(`perch:${body.dataset.rigSide}`);
  if (Math.abs(roll) > 4) seen.add('roll');
  let dial = body.textContent.match(/\d+:\d\d/);
  if (dial) seen.add(`dial:${dial[0]}`);
  if (body.querySelector('[style*="url(\\"data:"]')) seen.add('photo');
  for (let eye of visor.querySelectorAll('[data-eye]')) {
    let transform = eye.style.transform || '';
    if (/scaleY\(0\.12\)/.test(transform)) seen.add('eyes:blink');
    let [, x = 0] = /translate\(([^,]+)px/.exec(transform) ?? [];
    if (Math.abs(Number(x)) > 0.5) seen.add('eyes:gaze');
  }
  let mouth = findMouth(body);
  if (mouth && Number(mouth.style.opacity) > 0.3 && parseFloat(mouth.style.height) > 4) seen.add('mouth:open');
  let orbitBeads = [...body.querySelectorAll('span')].filter((span) => span.style.willChange === 'transform');
  if (orbitBeads.some((bead) => Number(bead.style.opacity) > 0.2)) seen.add('beads');
  if (Number(overlay.querySelector('.pc-rig-cloud')?.style.opacity) > 0) seen.add('cloud');
  let hands = [...overlay.querySelectorAll('svg.pc-hand')].filter((hand) => hand.style.display !== 'none');
  if (hands.length) seen.add(`arms:${hands.length}`);
  let closed = (character.arms.claw ?? PRESENTER_CLAW).paths(1);
  for (let hand of hands) {
    let fingers = [...hand.querySelectorAll('[data-claw-finger]')].map((finger) => finger.getAttribute('d'));
    if (fingers.length === closed.length && fingers.every((d, index) => d === closed[index])) seen.add('grip:closed');
    if (hand.querySelector('[data-ripple]')?.getAttribute('d')) seen.add('click:ripple');
  }
  own?.(body, seen);
}

/**
 * Plays the whole fixed script with a character and returns what each scenario showed, the pose at its marks (with
 * `ownPose(body)`, a text of its own parts' state there), every frame's pose, and `each(body, frame)` called per frame.
 *
 * @param {import('../../src/player/visual/rig-character.js').PresenterCharacter} character
 * @param {{ own?: (body: HTMLElement, seen: Set<string>) => void, ownPose?: (body: HTMLElement) => string }} [probe]
 */
export function playCharacter(character, { own, ownPose = () => '', each = null } = {}) {
  let { overlay, env, rigs } = createPresenterRigDom({
    character: character.id,
  });
  let played = 0;
  let createRig = env.createRig;
  env.createRig = (options) => createRig({
    ...options,
    onPlay: () => { played += 1; },
  });
  let seen = {};
  let marks = {};
  let poses = [];
  for (let frame of playPresenterRigScript(env)) {
    let shown = seen[frame.scenario] ??= new Set();
    observe(overlay, shown, character, own);
    for (let trace of frame.traces) {
      if (trace.type === 'mask-change') shown.add(`mask:${trace.mask}`);
      if (trace.type === 'state' && trace.drag) shown.add('drag');
    }
    let body = overlay.querySelector('.pc-rig-body');
    if (!body) continue;
    let pose = bodyPose(body);
    poses.push({
      scenario: frame.scenario,
      time: frame.time,
      ...pose,
    });
    each?.(body, frame);
    if (frame.mark) {
      marks[`${frame.scenario}:${frame.mark}`] = {
        ...pose,
        opacity: Number(body.style.opacity),
        cloud: Number(overlay.querySelector('.pc-rig-cloud').style.opacity),
        own: ownPose(body),
      };
    }
  }
  return {
    seen,
    marks,
    poses,
    played,
    rigs,
  };
}

/**
 * What every character shows in the fixed script: the coverage list of the Robla Robot's record with the character's
 * own second and third face plates, and what the frames show of each gesture on the way.
 *
 * @param {import('../../src/player/visual/rig-character.js').PresenterCharacter} character
 */
export function expectedCoverage(character) {
  let [, second, third] = character.faces.order;
  return {
    tour: ['arms:2', 'face:play', 'visor:down', 'visor:up', 'free-arm:throw', 'free-arm:push', 'cloud', 'dial:0:02',
      `mask:${second}`, `mask:${third}`, 'grip:closed', 'click:ripple', 'eyes:gaze', 'eyes:blink', 'mouth:open', 'beads',
      'drag', 'perch:right'],
    card: ['arms:2', 'visor:up', 'cloud', 'photo', 'mouth:open', 'grip:closed'],
    'reduced-motion': ['arms:2', 'visor:down', 'cloud'],
  };
}

/**
 * Flies a fresh character at `scale` to `point` (or flings it there by a drag) and returns every frame where its
 * declared extent leaves the 1280 x 800 window.
 *
 * @param {import('../../src/player/visual/rig-character.js').PresenterCharacter} character
 * @param {number} scale
 * @param {{ x: number, y: number }} point
 * @param {{ drag?: boolean }} [options]
 */
export function flyCharacterTo(character, scale, point, { drag = false } = {}) {
  let { window, overlay, env } = createPresenterRigDom({
    character: character.id,
  });
  let player = window.document.createElement('div');
  window.document.body.appendChild(player);
  env.place(player, {
    left: 560,
    top: 740,
    width: 160,
    height: 40,
  });
  let rig = env.createRig({
    character: character.id,
    resolvePlayer: () => player,
    resolveBodyScale: () => scale,
  });
  let body = overlay.querySelector('.pc-rig-body');
  let { extent } = presenterCharacterPlacement(character);
  let outside = [];
  let run = (ms, each = null) => {
    for (let time = 0; time < ms; time += 16) {
      each?.(time);
      env.advance(16);
      let pose = bodyPose(body);
      if (pose.scale < scale) continue;
      let drawn = {
        left: pose.x - extent.left * pose.scale,
        right: pose.x + extent.right * pose.scale,
        top: pose.y - extent.top * pose.scale,
        bottom: pose.y + extent.bottom * pose.scale,
      };
      if (drawn.left < 0 || drawn.top < 0 || drawn.right > 1280 || drawn.bottom > 800) outside.push(drawn);
    }
  };
  let pointer = (type, x, y) => {
    let event = new window.Event(type, {
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperties(event, {
      clientX: { value: x },
      clientY: { value: y },
      pointerId: { value: 3 },
      button: { value: 0 },
    });
    body.dispatchEvent(event);
  };
  rig.present();
  run(600);
  if (drag) {
    // Grab it and fling it into the corner.
    let { x, y } = bodyPose(body);
    pointer('pointerdown', x, y);
    let step = 0;
    run(400, () => {
      step += 1;
      pointer('pointermove', x + (point.x - x) * step / 25, y + (point.y - y) * step / 25);
    });
    pointer('pointerup', point.x, point.y);
    run(1200);
    return outside;
  }
  rig.setTarget(point, null);
  let from = {
    x: 640,
    y: 400,
  };
  run(2400, (time) => {
    let t = Math.min(1, time / 500);
    rig.move(from.x + (point.x - from.x) * t, from.y + (point.y - from.y) * t);
  });
  return outside;
}

/**
 * The element ids of two instances of a character on one page.
 *
 * @param {import('../../src/player/visual/rig-character.js').PresenterCharacter} character
 */
export function idsOfTwo(character) {
  let { overlay, env } = createPresenterRigDom({
    character: character.id,
  });
  let player = overlay.ownerDocument.createElement('div');
  for (let index = 0; index < 2; index += 1) {
    env.createRig({
      character: character.id,
      resolvePlayer: () => player,
    });
  }
  return [...overlay.querySelectorAll('[id]')].map((element) => element.id);
}

const SVG_TRANSFORM = /(translate|rotate|scale)\(([^)]*)\)/g;

/** Applies an SVG `transform` attribute (translate, rotate about a point, scale) to a point. */
function transformPoint(transform, [x, y]) {
  let steps = [...(transform ?? '').matchAll(SVG_TRANSFORM)].map(([, kind, args]) => [kind, args.trim().split(/[\s,]+/).map(Number)]);
  for (let [kind, args] of steps.reverse()) {
    if (kind === 'translate') [x, y] = [x + args[0], y + (args[1] ?? 0)];
    else if (kind === 'scale') [x, y] = [x * args[0], y * (args[1] ?? args[0])];
    else {
      let [angle, cx = 0, cy = 0] = args;
      let turn = angle * Math.PI / 180;
      [x, y] = [cx + (x - cx) * Math.cos(turn) - (y - cy) * Math.sin(turn), cy + (x - cx) * Math.sin(turn) + (y - cy) * Math.cos(turn)];
    }
  }
  return [x, y];
}

/** The points that bound a shape (a path's points and control points, a polygon's corners, a circle's box). */
function shapePoints(shape) {
  let number = (name) => Number(shape.getAttribute(name) ?? 0);
  let tag = shape.tagName.toLowerCase();
  if (tag === 'circle' || tag === 'ellipse') {
    let rx = number(tag === 'circle' ? 'r' : 'rx');
    let ry = number(tag === 'circle' ? 'r' : 'ry');
    let [cx, cy] = [number('cx'), number('cy')];
    return [[cx - rx, cy - ry], [cx + rx, cy - ry], [cx - rx, cy + ry], [cx + rx, cy + ry]];
  }
  let text = tag === 'path' ? shape.getAttribute('d') : shape.getAttribute('points');
  if (/[^MLCQZ\d\s.,-]/.test(text)) throw new Error(`only absolute M, L, C, Q paths: ${text}`);
  let numbers = text.match(/-?[\d.]+/g).map(Number);
  return Array.from({ length: numbers.length / 2 }, (_, index) => [numbers[index * 2], numbers[index * 2 + 1]]);
}

/**
 * How far the body's art (its SVG layers drawn in body units round the centre) reaches past the declared extent at
 * any roll up to `rollDeg`, per side, in body units: each shape's points with their transforms, widened by half the
 * stroke. Negative values are room left.
 *
 * @param {HTMLElement} body
 * @param {import('../../src/player/visual/rig-character.js').PresenterCharacter} character
 * @param {number} rollDeg
 */
export function artBeyondExtent(body, character, rollDeg) {
  let { extent } = presenterCharacterPlacement(character);
  let beyond = {
    left: -Infinity,
    right: -Infinity,
    top: -Infinity,
    bottom: -Infinity,
  };
  let layers = [...body.querySelectorAll('svg')].filter((svg) => svg.getAttribute('viewBox')?.startsWith('-45 '));
  for (let shape of layers.flatMap((svg) => [...svg.querySelectorAll('path, polygon, circle, ellipse')])) {
    let chain = [];
    let stroke = 0;
    for (let node = shape; node && node.tagName.toLowerCase() !== 'svg'; node = node.parentElement) {
      chain.push(node.getAttribute('transform'));
      if (!stroke && node.getAttribute('stroke') && node.getAttribute('stroke') !== 'none') stroke = Number(node.getAttribute('stroke-width') ?? 1);
    }
    let points = shapePoints(shape).map((point) => chain.reduce((at, transform) => transformPoint(transform, at), point));
    for (let step = -4; step <= 4; step += 1) {
      let turn = rollDeg * step / 4 * Math.PI / 180;
      for (let [x, y] of points) {
        let [rx, ry] = [x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn)];
        beyond.left = Math.max(beyond.left, -rx + stroke / 2 - extent.left);
        beyond.right = Math.max(beyond.right, rx + stroke / 2 - extent.right);
        beyond.top = Math.max(beyond.top, -ry + stroke / 2 - extent.top);
        beyond.bottom = Math.max(beyond.bottom, ry + stroke / 2 - extent.bottom);
      }
    }
  }
  return beyond;
}

/**
 * How fast a character flies most of the way: the 90th percentile of its frame-to-frame speed (px/s) over the tour's
 * flights before the drag, from the entrance to the far target. Single frames of a push-off or a clamp do not count.
 *
 * @param {{ scenario: string, time: number, x: number, y: number }[]} poses
 */
export function cruiseSpeed(poses) {
  let tour = poses.filter((pose) => pose.scenario === 'tour' && pose.time < 6000);
  let speeds = tour.slice(1).map((pose, index) => Math.hypot(pose.x - tour[index].x, pose.y - tour[index].y)
    / (pose.time - tour[index].time) * 1000).sort((a, b) => b - a);
  return speeds[Math.floor(speeds.length / 10)];
}
