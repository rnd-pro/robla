import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PLACEMENT_DEFAULTS,
  placeAvatar,
  resolvePlacement,
  standAvatar,
  standAvatarPlacement,
} from '../src/avatar/layout.js';

/** A half figure on a 1024 x 1536 canvas: its cut at the canvas bottom, eyes at 600, head reaching 120..900 across. */
const STANCE = {
  view: {
    x: 0,
    y: 0,
    width: 1024,
    height: 1536,
  },
  eyes: [
    512,
    600,
  ],
  reach: {
    top: 100,
    left: 120,
    right: 900,
  },
};

/** A tall phone: the header ends at 45, the active panel starts at 337, the stand line (behind it) at 624. */
const PHONE = {
  width: 390,
  height: 787,
};
const PHONE_LAYOUT = {
  top: 45,
  panel: 337,
  bottom: 624,
  rise: 337,
  align: 'eyes',
  maxScale: 0.3,
};

/** Where a canvas point is drawn in the box through placeAvatar, as the renderer draws it. */
const drawnAt = (view, box, [x, y]) => {
  let place = placeAvatar(view, box);
  return [
    place.x + x * place.scale,
    place.y + y * place.scale,
  ];
};

test('settings resolve from the engine defaults through the profile, the avatar, the scene and the timed overrides', () => {
  assert.deepEqual(resolvePlacement(), PLACEMENT_DEFAULTS);
  assert.equal(resolvePlacement({
    profile: 'tour-mobile',
  }).anchor, 'adaptive');
  let avatar = {
    eyeTarget: 0.4,
    profiles: {
      'tour-mobile': {
        anchor: 'eye-line',
      },
    },
  };
  let scene = {
    clearance: 0.06,
  };
  let timed = [
    {
      atMs: 1000,
      untilMs: 2000,
      anchor: 'head-top',
    },
  ];
  let at = (timeMs, profile = 'tour-mobile') => resolvePlacement({
    profile,
    avatar,
    scene,
    timed,
    timeMs,
  });
  assert.deepEqual([at(0).anchor, at(0).eyeTarget, at(0).clearance, at(0).fit], ['eye-line', 0.4, 0.06, 'crop']);
  assert.equal(at(1500).anchor, 'head-top', 'a timed override over the others while it lasts');
  assert.equal(at(2000).anchor, 'eye-line');
  assert.equal(at(0, 'card').anchor, 'bottom', 'per-profile overrides stay in their profile');
  assert.equal(resolvePlacement({
    avatar: {
      eyeTarget: 5,
      anchor: 'nowhere',
    },
  }).eyeTarget, 0.8, 'out of bounds is clamped, unknown values are left out');
});

test('every anchor takes the same size; eye-line puts the eyes on the target and protects the head', () => {
  let placed = Object.fromEntries(['bottom', 'stand', 'head-top', 'eye-line'].map((anchor) => [anchor, standAvatarPlacement(STANCE, PHONE, {
    ...PHONE_LAYOUT,
    anchor,
  })]));
  assert.equal(placed.bottom.scale, 0.3);
  assert.equal(placed['head-top'].scale, 0.3);
  assert.ok(Math.abs(placed['head-top'].headTop - placed['head-top'].limit) < 1e-9, 'head-top: the reach at the clearance');
  let eyeLine = placed['eye-line'];
  let target = 45 + 0.45 * (337 - 45);
  assert.ok(Math.abs(eyeLine.target - target) < 1e-9 && Math.abs(eyeLine.eyes[1] - target) < 1e-9, 'eyes on the target');
  assert.ok(eyeLine.headTop >= eyeLine.limit - 1e-9, 'the head reach stays below the clearance');
  assert.ok(eyeLine.scale < 0.3 && eyeLine.constraints.includes('head-scale'), 'made smaller around the eyes for the head');
  let [, eyes] = drawnAt(eyeLine.view, PHONE, STANCE.eyes);
  assert.ok(Math.abs(eyes - target) < 1e-9, 'the view draws the eyes there');
  // A lower target leaves the head room: full size, eyes still on the target.
  let low = standAvatarPlacement(STANCE, PHONE, {
    ...PHONE_LAYOUT,
    anchor: 'eye-line',
    eyeTarget: 0.7,
  });
  assert.ok(low.scale === 0.3 && Math.abs(low.eyes[1] - (45 + 0.7 * 292)) < 1e-9);
});

test('head-top and eye-line never open a gap above their line, and crop keeps the head inside', () => {
  let small = {
    ...PHONE_LAYOUT,
    maxScale: 0.1,
  };
  for (let anchor of ['head-top', 'eye-line']) {
    let placed = standAvatarPlacement(STANCE, PHONE, {
      ...small,
      anchor,
    });
    let [, bottom] = drawnAt(placed.view, PHONE, [0, 1536]);
    assert.ok(bottom >= 337 - 1e-9 && placed.constraints.includes('gap'), `${anchor}: down to the line`);
    let crop = standAvatarPlacement(STANCE, PHONE, {
      ...PHONE_LAYOUT,
      maxScale: Infinity,
      anchor,
      fit: 'crop',
    });
    let [left, top] = drawnAt(crop.view, PHONE, [STANCE.reach.left, STANCE.reach.top]);
    let [right] = drawnAt(crop.view, PHONE, [STANCE.reach.right, 0]);
    assert.ok(left >= 0.04 * PHONE.width - 1e-9 && right <= 0.96 * PHONE.width + 1e-9 && top >= crop.limit - 1e-9, anchor);
  }
});

test('bottom offset, scale and zoom limit change the stand as asked', () => {
  let box = {
    width: 326,
    height: 573.9,
  };
  let raised = standAvatarPlacement(STANCE, box, {
    bottomOffset: 0.1,
  });
  let [, bottom] = drawnAt(raised.view, box, [0, 1536]);
  assert.ok(Math.abs(bottom - 0.9 * box.height) < 1e-9);
  let smaller = standAvatarPlacement(STANCE, box, {
    scale: 0.8,
  });
  assert.ok(Math.abs(smaller.scale - 0.8 * (box.width / 1024)) < 1e-9);
  let zoomed = standAvatarPlacement(STANCE, box, {
    fit: 'crop',
    maxZoom: 1.1,
  });
  assert.ok(Math.abs(zoomed.scale - 1.1 * (box.width / 1024)) < 1e-9 && zoomed.constraints.includes('crop:zoom-limit'));
});

test('without a measured head reach the whole region counts as the head', () => {
  let box = {
    width: 400,
    height: 400,
  };
  let placed = standAvatarPlacement({
    ...STANCE,
    reach: null,
  }, box);
  let [, top] = drawnAt(placed.view, box, [0, 0]);
  assert.ok(top >= placed.limit - 1e-9, 'the region top stays below the clearance');
  assert.deepEqual(standAvatar({
    ...STANCE,
    reach: null,
  }, box), placed.view);
});

test('adaptive aims the eyes at the target at no less than its minimum scale and lets them sit lower for the head', () => {
  let place = (settings = {}, layout = PHONE_LAYOUT) => standAvatarPlacement(STANCE, PHONE, {
    ...layout,
    anchor: 'adaptive',
    ...settings,
  });
  let free = 337 - 45;
  let target = 45 + 0.45 * free;
  let headTop = standAvatarPlacement(STANCE, PHONE, {
    ...PHONE_LAYOUT,
    anchor: 'head-top',
  });
  let held = place();
  assert.ok(Math.abs(held.scale - 0.85 * headTop.scale) < 1e-9, 'readable: the minimum scale of head-top');
  assert.ok(held.eyes[1] > target && Math.abs(held.headTop - held.limit) < 1e-9, 'eyes lower, head at the clearance');
  assert.ok((held.eyes[1] - target) / free <= 0.25 && held.fallback === null);
  assert.deepEqual(held.constraints, ['max-scale', 'min-scale', 'eyes-lower']);
  let [, eyes] = drawnAt(held.view, PHONE, STANCE.eyes);
  assert.ok(Math.abs(eyes - held.eyes[1]) < 1e-9, 'the view draws the eyes where it says');
  let small = place({
    minScale: 0.7,
  });
  assert.ok(Math.abs(small.eyes[1] - target) < 1e-9 && small.constraints.includes('head-scale'), 'room enough: on target');
  assert.ok(small.headTop >= small.limit - 1e-9);
  let low = place({
    eyeTarget: 0.7,
  });
  assert.ok(low.scale === headTop.scale && Math.abs(low.eyes[1] - (45 + 0.7 * free)) < 1e-9 && low.constraints.includes('target'));
  let clipped = place({
    headGuard: false,
  });
  assert.ok(Math.abs(clipped.eyes[1] - target) < 1e-9 && clipped.headTop < clipped.limit, 'unprotected: the head passes');
  assert.ok(clipped.constraints.includes('head-clip'));
});

test('adaptive falls back to head-top for missing data and infeasible constraints, and says why', () => {
  let headTop = (stance = STANCE, layout = PHONE_LAYOUT) => standAvatarPlacement(stance, PHONE, {
    ...layout,
    anchor: 'head-top',
  });
  let adaptive = (stance, settings = {}, layout = PHONE_LAYOUT) => standAvatarPlacement(stance, PHONE, {
    ...layout,
    anchor: 'adaptive',
    ...settings,
  });
  let cases = {
    'no-reach': [
      {
        ...STANCE,
        reach: null,
      },
      {},
      PHONE_LAYOUT,
    ],
    deviation: [
      STANCE,
      {
        minScale: 1,
        eyeDeviation: 0.05,
      },
      PHONE_LAYOUT,
    ],
    gap: [
      STANCE,
      {},
      {
        ...PHONE_LAYOUT,
        maxScale: 0.1,
      },
    ],
  };
  for (let [reason, [stance, settings, layout]] of Object.entries(cases)) {
    let placed = adaptive(stance, settings, layout);
    let reference = headTop(stance, layout);
    assert.equal(placed.fallback, reason);
    assert.deepEqual(placed.view, reference.view, `${reason}: the head-top placement`);
    assert.deepEqual(placed.constraints, [...reference.constraints, `fallback:${reason}`]);
  }
  assert.equal(adaptive(STANCE, {}, PHONE_LAYOUT).fallback, null);
  assert.deepEqual(resolvePlacement({
    scene: {
      anchor: 'adaptive',
      minScale: 0.2,
      eyeDeviation: 0.3,
      headGuard: false,
    },
  }), {
    ...PLACEMENT_DEFAULTS,
    anchor: 'adaptive',
    minScale: 0.5,
    eyeDeviation: 0.3,
    headGuard: false,
  });
});
