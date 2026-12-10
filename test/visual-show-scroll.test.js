import test from 'node:test';
import assert from 'node:assert/strict';
import { aimFor, animateScrollWithHand, planFlick, resolveScrollAnchor, scrollContainers } from '../src/player/visual/scroll.js';

test('a small target is centred in the readable area, not in the window', () => {
  const area = { top: 100, bottom: 600 };
  const { current, aim } = aimFor({ top: 300, height: 40 }, area, { innerHeight: 800 });
  assert.equal(current, 320);
  assert.equal(aim, 350);
});

test('without an area the whole window is the area', () => {
  const { current, aim } = aimFor({ top: 300, height: 40 }, null, { innerHeight: 800 });
  assert.equal(current, 320);
  assert.equal(aim, 400);
});

test('a target taller than the area starts at the top of the area', () => {
  const area = { top: 100, bottom: 400 };
  const { current, aim } = aimFor({ top: 500, height: 900 }, area, { innerHeight: 800 });
  assert.equal(current, 500);
  assert.equal(aim, 112);
});

test('a target without its own box is replaced by the block after it', () => {
  const block = { offsetHeight: 80, classList: { contains: () => false } };
  const target = {
    offsetHeight: 0,
    nextElementSibling: block,
    classList: { contains: (name) => name === 'portfolio-tour-target' },
  };
  assert.equal(resolveScrollAnchor(target), block);
});

test('scrollable containers are collected from the target up to the window, the window last', () => {
  const doc = { scrollingElement: { scrollHeight: 2000, clientHeight: 800, scrollWidth: 0, clientWidth: 0, name: 'window' } };
  const panel = { scrollHeight: 900, clientHeight: 300, scrollWidth: 0, clientWidth: 0, name: 'panel', parentElement: null };
  const target = { parentElement: panel };
  panel.parentElement = { scrollHeight: 100, clientHeight: 100, scrollWidth: 0, clientWidth: 0, parentElement: null };
  const found = scrollContainers(target, doc).map((element) => element.name);
  assert.deepEqual(found, ['panel', 'window']);
});

test('a flicked page leaves the hand at its speed, slows down all the way and stops on the target', () => {
  const flick = planFlick({ distance: 2000, height: 600, durationMs: 800 });
  const speed = (ms) => flick.at(ms + 1).page - flick.at(ms).page;
  assert.ok(flick.pushMs < 250 && Math.abs(flick.durationMs - 800) < 1, 'a short push and a long glide');
  assert.equal(flick.at(flick.pushMs / 2).page, flick.at(flick.pushMs / 2).hand, 'the hand holds the page');
  assert.ok(Math.abs(speed(flick.pushMs + 1) / speed(flick.pushMs - 2) - 1) < 0.1, 'no jerk on release');
  const glide = [0.2, 0.4, 0.6, 0.8, 0.95].map((share) => speed(flick.pushMs + share * (flick.durationMs - flick.pushMs - 2)));
  assert.deepEqual(glide, [...glide].sort((a, b) => b - a));
  assert.ok(glide.at(-1) < 0.1, 'the landing is soft');
  assert.ok(Math.abs(flick.at(flick.durationMs).page - 2000) < 1e-6);
  assert.ok(flick.at(flick.durationMs).hand < 600, 'the hand stays over the box');
});

test('a long way is one grip of the hand, a shorter one is pushed', async () => {
  const grips = async (top) => {
    let now = 0;
    const view = {
      innerHeight: 600,
      requestAnimationFrame: (callback) => { setImmediate(() => callback(now += 16)); return 1; },
      cancelAnimationFrame() {},
    };
    const boundary = {
      scrollTop: 0, scrollLeft: 0, scrollHeight: 6000, clientHeight: 600,
      contains: () => true,
      getBoundingClientRect: () => ({ left: 0, top: 0, bottom: 600, width: 400, height: 600 }),
    };
    const target = { scrollIntoView() {}, getBoundingClientRect: () => ({ top: top - boundary.scrollTop, height: 100 }) };
    let count = 0;
    const cursor = { planApproach: () => null, presentCursorFrame() {}, setGrip: (closed) => { count += closed ? 1 : 0; } };
    await animateScrollWithHand(target, { document: { defaultView: view }, cursor, durationMs: 1200, scrollBoundary: boundary });
    assert.equal(boundary.scrollTop, top - 250);
    return count;
  };
  assert.equal(await grips(4000), 1);
  assert.ok(await grips(950) > 1);
});
