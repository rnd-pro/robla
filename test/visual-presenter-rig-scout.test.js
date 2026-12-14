import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  MAX_PRESENTER_EXTENT_PX,
  PRESENTER_CHARACTERS,
  presenterCharacterPlacement,
  presenterCharacterProblems,
  resolvePresenterCharacter,
} from '../src/player/visual/index.js';
import { bodyPose, createPresenterRigDom } from './helpers/presenter-rig-dom.js';
import { playPresenterRigScript } from './helpers/presenter-rig-script.js';

const SCOUT = PRESENTER_CHARACTERS['scout-robla-robot'];
const [, SECOND_FACE, THIRD_FACE] = SCOUT.faces.order;

/** What a frame shows of the Scout: its gestures, actions, face and moving parts, as `kind:value` items. */
function observe(overlay, seen) {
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
  let mouth = [...body.children].find((child) => child.firstElementChild?.style.display === 'none' && child.style.transform);
  if (mouth && Number(mouth.style.opacity) > 0.3 && parseFloat(mouth.style.height) > 4) seen.add('mouth:open');
  let orbitBeads = [...body.querySelectorAll('span')].filter((span) => span.style.willChange === 'transform');
  if (orbitBeads.some((bead) => Number(bead.style.opacity) > 0.2)) seen.add('beads');
  let fans = [...body.querySelectorAll('[data-scout-fan]')];
  if (fans.some((fan) => /rotate\(-?[1-9]/.test(fan.getAttribute('transform')))) seen.add('fans:spin');
  if (Number(body.querySelector('[data-scout-led]').getAttribute('opacity')) >= 0.9) seen.add('led:lit');
  if (Number(overlay.querySelector('.pc-rig-cloud')?.style.opacity) > 0) seen.add('cloud');
  let hands = [...overlay.querySelectorAll('svg.pc-hand')].filter((hand) => hand.style.display !== 'none');
  if (hands.length) seen.add(`arms:${hands.length}`);
  let closed = SCOUT.arms.claw.paths(1);
  for (let hand of hands) {
    let fingers = [...hand.querySelectorAll('[data-claw-finger]')].map((finger) => finger.getAttribute('d'));
    if (fingers.length === closed.length && fingers.every((d, index) => d === closed[index])) seen.add('grip:closed');
    if (hand.querySelector('[data-ripple]')?.getAttribute('d')) seen.add('click:ripple');
  }
}

/** Plays the whole fixed script with the Scout and returns what each scenario showed, and the state at its marks. */
function playScout() {
  let { overlay, env, rigs } = createPresenterRigDom({
    character: SCOUT.id,
  });
  let played = 0;
  let createRig = env.createRig;
  env.createRig = (options) => createRig({
    ...options,
    onPlay: () => { played += 1; },
  });
  let seen = {};
  let marks = {};
  let rolls = [];
  for (let frame of playPresenterRigScript(env)) {
    let shown = seen[frame.scenario] ??= new Set();
    observe(overlay, shown);
    for (let trace of frame.traces) {
      if (trace.type === 'mask-change') shown.add(`mask:${trace.mask}`);
      if (trace.type === 'state' && trace.drag) shown.add('drag');
    }
    let body = overlay.querySelector('.pc-rig-body');
    if (body) {
      let pose = bodyPose(body);
      rolls.push({
        scenario: frame.scenario,
        roll: pose.roll,
      });
      if (frame.mark) {
        marks[`${frame.scenario}:${frame.mark}`] = {
          ...pose,
          opacity: Number(body.style.opacity),
          cloud: Number(overlay.querySelector('.pc-rig-cloud').style.opacity),
          fans: [...body.querySelectorAll('[data-scout-fan]')].map((fan) => fan.getAttribute('transform')).join(' '),
        };
      }
    }
  }
  return {
    seen,
    marks,
    rolls,
    played,
    rigs,
  };
}

test('the Scout is a complete character, chosen by its id, with its own placement', () => {
  assert.deepEqual(presenterCharacterProblems(SCOUT), []);
  assert.equal(resolvePresenterCharacter('scout-robla-robot'), SCOUT);
  let placement = presenterCharacterPlacement(SCOUT);
  for (let side of ['left', 'right', 'top', 'bottom']) {
    assert.ok(placement.extent[side] >= placement.collision && placement.extent[side] <= MAX_PRESENTER_EXTENT_PX, side);
  }
  assert.equal(SCOUT.arms.claw.paths(0).length, 3);
  assert.notDeepEqual(SCOUT.arms.claw.paths(0), SCOUT.arms.claw.paths(1));
  assert.ok(SCOUT.faces.order.length >= 3);
});

test('a placement past the footprint, or a claw without its fingers, is refused', () => {
  let problems = presenterCharacterProblems({
    ...SCOUT,
    geometry: {
      ...SCOUT.geometry,
      collision: 0,
      extent: {
        ...SCOUT.geometry.extent,
        left: MAX_PRESENTER_EXTENT_PX + 1,
      },
      eye: {
        x: 0,
      },
    },
    arms: {
      ...SCOUT.arms,
      claw: {
        ...SCOUT.arms.claw,
        markup: '<path data-claw-finger/>',
      },
    },
  });
  assert.deepEqual(problems, [
    'geometry.collision: a positive number',
    `geometry.extent: left, right, top and bottom, each positive and at most ${MAX_PRESENTER_EXTENT_PX}`,
    'geometry.eye: { x, y }',
    'arms.claw: { paths, markup } with one [data-claw-finger] per path',
  ]);
});

test('the Scout plays the fixed script and reaches every gesture and action the Robla Robot does', () => {
  let { seen, marks, played, rigs } = playScout();
  assert.ok(rigs.every(({ options }) => options.character === SCOUT.id));
  // The coverage list of the Robla Robot's record, with the Scout's own faces.
  let expected = {
    tour: ['arms:2', 'face:play', 'visor:down', 'visor:up', 'free-arm:throw', 'free-arm:push', 'cloud', 'dial:0:02',
      `mask:${SECOND_FACE}`, `mask:${THIRD_FACE}`],
    card: ['arms:2', 'visor:up', 'cloud'],
    'reduced-motion': ['arms:2', 'visor:down', 'cloud'],
  };
  // And what the frames show of each gesture on the way.
  expected.tour.push('grip:closed', 'click:ripple', 'eyes:gaze', 'eyes:blink', 'mouth:open', 'beads', 'roll', 'fans:spin',
    'led:lit', 'drag', 'perch:right');
  expected.card.push('photo', 'mouth:open', 'grip:closed');
  for (let [name, items] of Object.entries(expected)) {
    for (let item of items) assert.ok(seen[name].has(item), `${name} shows ${item}: ${[...seen[name]].join(', ')}`);
  }
  // A click on the paused face plays the show.
  assert.equal(played, 1);
  // Subtitles off hide the cloud while it speaks; away sends it beside the player; hide takes it off the stage.
  assert.equal(marks['tour:subtitles-off'].cloud, 0);
  let rest = 1040 - SCOUT.geometry.extent.right - 18;
  assert.ok(Math.abs(marks['tour:away'].x - rest) < 20, `away at ${marks['tour:away'].x}, rest ${rest}`);
  assert.equal(marks['tour:hidden'].opacity, 0);
});

test('the Scout leans harder than the Robla Robot, within its limit, and holds still under reduced motion', () => {
  let { rolls, marks } = playScout();
  let moving = rolls.filter((sample) => sample.scenario !== 'reduced-motion').map((sample) => Math.abs(sample.roll));
  let limit = SCOUT.motion.roll.limitDeg + SCOUT.motion.hover.wobble.amplitude;
  assert.ok(Math.max(...moving) > 16, `largest roll ${Math.max(...moving)}`);
  assert.ok(Math.max(...moving) <= limit + 1e-9, `largest roll ${Math.max(...moving)} over ${limit}`);
  let still = rolls.filter((sample) => sample.scenario === 'reduced-motion');
  assert.ok(still.every((sample) => sample.roll === 0));
  assert.equal(marks['reduced-motion:speech'].fans, marks['reduced-motion:rest'].fans);
});

/** Flies the Scout at `scale` to `point` and reports every frame where its drawn extent leaves the window. */
function flyTo(scale, point, { drag = false } = {}) {
  let { window, overlay, env } = createPresenterRigDom({
    character: SCOUT.id,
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
    character: SCOUT.id,
    resolvePlayer: () => player,
    resolveBodyScale: () => scale,
  });
  let body = overlay.querySelector('.pc-rig-body');
  let { extent } = presenterCharacterPlacement(SCOUT);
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

test('the Scout keeps its whole drawing on screen at every edge and corner, at body scale 1 and 1.5', () => {
  let targets = [
    [4, 4],
    [640, 4],
    [1276, 4],
    [4, 400],
    [1276, 400],
    [4, 796],
    [640, 796],
    [1276, 796],
  ];
  for (let scale of [1, 1.5]) {
    for (let [x, y] of targets) {
      let point = {
        x,
        y,
      };
      assert.deepEqual(flyTo(scale, point).slice(0, 1), [], `reaching ${x},${y} at scale ${scale}`);
      assert.deepEqual(flyTo(scale, point, {
        drag: true,
      }).slice(0, 1), [], `flung to ${x},${y} at scale ${scale}`);
    }
  }
});

test('two Scouts on one page share no element ids', () => {
  let { overlay, env } = createPresenterRigDom({
    character: SCOUT.id,
  });
  let player = overlay.ownerDocument.createElement('div');
  for (let index = 0; index < 2; index += 1) {
    env.createRig({
      character: SCOUT.id,
      resolvePlayer: () => player,
    });
  }
  let ids = [...overlay.querySelectorAll('[id]')].map((element) => element.id);
  assert.equal(new Set(ids).size, ids.length);
});
