import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseHTML } from 'linkedom';

import { createFrameExport } from '../src/player/frame-export.js';
import createPresenterRig from '../src/player/visual/rig.js';
import { playPresenterRigScript, RIG_FRAME_MS } from './helpers/presenter-rig-script.js';

// The Robla Robot must look and move the same frame for frame while the rig changes underneath it. The recorded digest
// of every frame (the rig's DOM and its trace) was taken from the rig before it took characters. After an intended
// change to the Robla Robot, record it again with `ROBLA_RECORD_RIG_PARITY=1` and review the change in a browser.
const RECORD_URL = new URL('./fixtures/presenter-rig-parity.json', import.meta.url);

// The rig builds layer-local boxes with the global `DOMRect` (`localCoordinates`), which Node does not have.
globalThis.DOMRect ??= class DOMRect {
  constructor(x = 0, y = 0, width = 0, height = 0) {
    Object.assign(this, {
      x,
      y,
      width,
      height,
      left: x,
      top: y,
      right: x + width,
      bottom: y + height,
    });
  }
};

// The last bits of a computed float differ between Node versions (the CI runs older ones than a developer may), so
// every decimal is recorded to a thousandth of a px, far below anything a browser draws.
const DECIMAL = /-?\d+\.\d+(?:e[-+]?\d+)?|-?\d+e[-+]?\d+/g;
const roundNumbers = (text) => text.replace(DECIMAL, (number) => String(Math.round(Number(number) * 1000) / 1000));

function polygonLength(d) {
  let numbers = (d ?? '').match(/-?[\d.]+(?:e-?\d+)?/g)?.map(Number) ?? [];
  let length = 0;
  for (let index = 2; index + 1 < numbers.length; index += 2) {
    length += Math.hypot(numbers[index] - numbers[index - 2], numbers[index + 1] - numbers[index - 1]);
  }
  return length;
}

function playInDom() {
  let { window } = parseHTML('<!doctype html><html><head></head><body></body></html>');
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    value: 1280,
  });
  Object.defineProperty(window, 'innerHeight', {
    configurable: true,
    value: 800,
  });
  window.performance = { now: () => 0 };
  window.getComputedStyle = (element) => ({
    opacity: element.style?.opacity || '1',
    content: 'none',
  });
  let clock = createFrameExport(window);
  let overlay = window.document.createElement('div');
  overlay.className = 'pc-overlay';
  window.document.body.appendChild(overlay);
  let box = (left, top, width, height) => ({
    x: left,
    y: top,
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
  });
  let env = {
    win: window,
    overlay,
    createRig({ resolvePlayer, ...options }) {
      let rig = createPresenterRig(overlay, resolvePlayer, options);
      // No layout here: every part of the body takes the body's own box, from its transform, so the arms leave its
      // left and right edges and are drawn.
      let body = overlay.querySelector('.pc-rig-body');
      let layout = () => {
        let transform = body.style.transform || '';
        let [, x = 0, y = 0] = /translate\(([^,]+)px, ([^)]+)px\)/.exec(transform) ?? [];
        let [, scale = 0] = /scale\(([^)]+)\)/.exec(transform) ?? [];
        let half = parseFloat(body.style.width) / 2 * Number(scale);
        return box(Number(x) - half, Number(y) - half, half * 2, half * 2);
      };
      for (let element of [body, ...body.querySelectorAll('*')]) element.getBoundingClientRect = layout;
      // The hose aligns its dashes by its length: the length of its control polygon stands in for it.
      for (let path of overlay.querySelectorAll('svg.pc-hand path')) path.getTotalLength = () => polygonLength(path.getAttribute('d'));
      return rig;
    },
    advance: (ms) => clock.advance(ms),
    now: () => window.performance.now(),
    place(element, { left, top, width, height }) {
      element.getBoundingClientRect = () => box(left, top, width, height);
    },
  };
  let scenarios = {};
  /** What the frames showed, per scenario: faces, visor positions, free-arm phases, the cloud, the dial, face changes. */
  let seen = {};
  for (let frame of playPresenterRigScript(env)) {
    let body = overlay.querySelector('.pc-rig-body');
    let shown = seen[frame.scenario] ??= new Set();
    if (body) {
      shown.add(`face:${body.dataset.face || ''}`);
      shown.add(`visor:${body.querySelector('[data-rig-mask]').getAttribute('data-rig-mask')}`);
      shown.add(`free-arm:${body.dataset.rigFree}`);
      let dial = body.textContent.match(/\d+:\d\d/);
      if (dial) shown.add(`dial:${dial[0]}`);
    }
    if (overlay.querySelector('.pc-rig-cloud')?.style.opacity > 0) shown.add('cloud');
    let hands = [...overlay.querySelectorAll('svg.pc-hand')].filter((hand) => hand.style.display !== 'none');
    if (hands.length) shown.add(`arms:${hands.length}`);
    for (let trace of frame.traces) if (trace.type === 'mask-change') shown.add(`mask:${trace.mask}`);
    let styles = [...window.document.head.querySelectorAll('style')].map((style) => style.textContent).join('\n');
    let drawn = roundNumbers(`${overlay.outerHTML}\n${styles}\n${JSON.stringify(frame.traces)}`);
    let digest = createHash('sha256').update(drawn).digest('hex');
    let scenario = scenarios[frame.scenario] ??= {
      frames: 0,
      digests: [],
    };
    scenario.frames += 1;
    scenario.digests.push(digest.slice(0, 12));
  }
  return {
    scenarios,
    seen,
  };
}

test('the Robla Robot draws every frame of the fixed script as recorded', () => {
  let played = playInDom().scenarios;
  if (process.env.ROBLA_RECORD_RIG_PARITY === '1') {
    writeFileSync(RECORD_URL, `${JSON.stringify({
      frameMs: RIG_FRAME_MS,
      scenarios: played,
    }, null, 1)}\n`);
  }
  let recorded = JSON.parse(readFileSync(RECORD_URL, 'utf8'));
  assert.equal(recorded.frameMs, RIG_FRAME_MS);
  assert.deepEqual(Object.keys(played), Object.keys(recorded.scenarios));
  for (let [name, { frames, digests }] of Object.entries(recorded.scenarios)) {
    let actual = played[name];
    assert.equal(actual.frames, frames, `${name}: frame count`);
    let first = digests.findIndex((digest, index) => digest !== actual.digests[index]);
    assert.equal(first, -1, `${name}: frame ${first + 1} (at ${(first + 1) * RIG_FRAME_MS} ms) differs from the record`);
  }
});

test('the fixed script exercises the rig, so the record means something', () => {
  let { seen } = playInDom();
  let expected = {
    tour: ['arms:2', 'face:play', 'visor:down', 'visor:up', 'free-arm:throw', 'free-arm:push', 'cloud', 'dial:0:02', 'mask:walle', 'mask:bot'],
    card: ['arms:2', 'visor:up', 'cloud'],
    'reduced-motion': ['arms:2', 'visor:down', 'cloud'],
  };
  for (let [name, items] of Object.entries(expected)) {
    for (let item of items) assert.ok(seen[name].has(item), `${name} shows ${item}: ${[...seen[name]].join(', ')}`);
  }
});
