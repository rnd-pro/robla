import { parseHTML } from 'linkedom';

import { createFrameExport } from '../../src/player/frame-export.js';
import createPresenterRig from '../../src/player/visual/rig.js';

// A page without layout for the presenter rig: a window of a fixed size, a frame clock the test advances, and boxes for
// what layout would measure. The rig's body parts take the body's own box from its transform, so the arms leave its
// edges and are drawn; a hose's length is the length of its control polygon.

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

const box = (left, top, width, height) => ({
  x: left,
  y: top,
  left,
  top,
  width,
  height,
  right: left + width,
  bottom: top + height,
});

function polygonLength(d) {
  let numbers = (d ?? '').match(/-?[\d.]+(?:e-?\d+)?/g)?.map(Number) ?? [];
  let length = 0;
  for (let index = 2; index + 1 < numbers.length; index += 2) {
    length += Math.hypot(numbers[index] - numbers[index - 2], numbers[index + 1] - numbers[index - 1]);
  }
  return length;
}

/**
 * Where the body is drawn: the translate, roll and scale of its transform.
 *
 * @param {HTMLElement} body
 */
export function bodyPose(body) {
  let transform = body.style.transform || '';
  let [, x = 0, y = 0] = /translate\(([^,]+)px, ([^)]+)px\)/.exec(transform) ?? [];
  let [, roll = 0] = /rotate\(([^)]+)deg\)/.exec(transform) ?? [];
  let [, scale = 0] = /scale\(([^)]+)\)/.exec(transform) ?? [];
  return {
    x: Number(x),
    y: Number(y),
    roll: Number(roll),
    scale: Number(scale),
  };
}

/**
 * A page for the rig and the hooks `playPresenterRigScript` takes. Each rig made through `env.createRig` is recorded in
 * `rigs` with its options.
 *
 * @param {{ width?: number, height?: number, character?: string }} [options]
 */
export function createPresenterRigDom({ width = 1280, height = 800, character } = {}) {
  let { window } = parseHTML('<!doctype html><html><head></head><body></body></html>');
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    value: width,
  });
  Object.defineProperty(window, 'innerHeight', {
    configurable: true,
    value: height,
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
  let rigs = [];
  let env = {
    win: window,
    overlay,
    character,
    createRig({ resolvePlayer, ...options }) {
      let rig = createPresenterRig(overlay, resolvePlayer, options);
      let body = [...overlay.querySelectorAll('.pc-rig-body')].at(-1);
      let layout = () => {
        let { x, y, scale } = bodyPose(body);
        let half = parseFloat(body.style.width) / 2 * scale;
        return box(x - half, y - half, half * 2, half * 2);
      };
      for (let element of [body, ...body.querySelectorAll('*')]) element.getBoundingClientRect = layout;
      for (let path of overlay.querySelectorAll('svg.pc-hand path')) path.getTotalLength = () => polygonLength(path.getAttribute('d'));
      rigs.push({
        rig,
        body,
        options,
      });
      return rig;
    },
    advance: (ms) => clock.advance(ms),
    now: () => window.performance.now(),
    place(element, { left, top, width: boxWidth, height: boxHeight }) {
      element.getBoundingClientRect = () => box(left, top, boxWidth, boxHeight);
    },
  };
  return {
    window,
    overlay,
    env,
    rigs,
  };
}
