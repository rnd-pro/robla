import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import * as visual from '../src/player/visual/index.js';

describe('robla/player/visual entrypoint', () => {
  it('exposes the cursor, contracts and motion helpers without a host runtime', () => {
    assert.equal(typeof visual.createPresenterCursor, 'function');
    assert.equal(typeof visual.normalizeShowDirective, 'function');
    assert.equal(typeof visual.createPresenterKinematicPlan, 'function');
    assert.equal(typeof visual.resolvePresenterGesturePolicy, 'function');
    assert.equal(visual.SHOW_CONTRACT_VERSION, 'robla-show-v1');
  });
});
