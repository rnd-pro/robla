import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CUT_REACH, bottomCutDrop, findBottomCuts, measureBottomEdge, pinBottomCut } from '../src/avatar/cut.js';
import { createRig } from '../src/avatar/rig.js';
import { CUT_BOTTOM, atlasReader, bottomCutAvatar } from './helpers/bottom-cut.js';

/** The cut of the partial-body fixture, and its rig. */
function partial() {
  let { avatar, atlas } = bottomCutAvatar('partial');
  return {
    avatar,
    rig: createRig(avatar),
    cut: findBottomCuts(avatar, atlas, atlasReader(atlas)).get('torso'),
  };
}

/** The lowest y of the cut's vertices. */
const highest = (cut, positions) => Math.min(...Array.from(cut.vertices, (index) => positions[2 * index + 1]));

test('a straight bottom cut is found with its fade; a rounded bottom and narrow flat parts are not cuts', () => {
  let { avatar, cut } = partial();
  assert.equal(cut.bottom, CUT_BOTTOM);
  assert.equal(cut.fade, 3, 'the two fading rows under the last solid one and the filtered edge texel');
  assert.ok(cut.frames.has('default'));
  let mesh = avatar.layers.find((layer) => layer.id === 'torso').mesh;
  assert.ok(cut.vertices.length > 2);
  assert.ok(Array.from(cut.vertices).every((index) => mesh.vertices[index][1] === CUT_BOTTOM));

  let full = bottomCutAvatar('full');
  assert.equal(findBottomCuts(full.avatar, full.atlas, atlasReader(full.atlas)).size, 0);

  // A band of 40 x 8 texels: a solid strip ending flat, 10 texels wide, is a flat part but too narrow for a cut.
  let band = new Uint8Array(40 * 8).fill(0);
  for (let y = 0; y < 8; y += 1) band.fill(255, y * 40 + 15, y * 40 + 25);
  let limits = {
    near: 1,
    far: 6,
    minWidth: 12,
  };
  assert.equal(measureBottomEdge({
    data: band,
    stride: 1,
  }, 40, 8, limits), null);
  assert.deepEqual(measureBottomEdge({
    data: band,
    stride: 1,
  }, 40, 8, {
    ...limits,
    minWidth: 8,
  }), {
    from: 15,
    to: 25,
    fade: 0,
  });
});

test('a breathing, turning cut is pinned past the region bottom; cuts far below or above it keep their positions', () => {
  let { rig, cut } = partial();
  let region = {
    edge: 300,
    height: 300,
    overlap: 1,
  };
  for (let values of [{}, { breath: 1 }, { breath: 1, 'body.yaw': -1 }, { breath: 1, 'body.yaw': 1 }]) {
    let positions = rig.evaluate(values).find((out) => out.id === 'torso').positions;
    let pinned = pinBottomCut(cut, positions, region);
    assert.ok(highest(cut, pinned) >= region.edge + region.overlap + 2 * cut.fade - 1e-3, JSON.stringify(values));
    // Only the band above the cut moves: the top of the torso stays.
    for (let i = 0; i < cut.restY.length; i += 1) {
      if (cut.restY[i] < 200) assert.equal(pinned[2 * i + 1], positions[2 * i + 1]);
      assert.equal(pinned[2 * i], positions[2 * i]);
    }
  }
  let positions = rig.evaluate({ breath: 1 }).find((out) => out.id === 'torso').positions;
  // The region ends well above the cut: the body sinks into the edge on its own.
  assert.equal(pinBottomCut(cut, positions, {
    ...region,
    edge: 250,
  }), positions);
  // The cut ends far above the region's bottom: the figure is framed with room below, and stays so.
  assert.equal(pinBottomCut(cut, positions, {
    edge: CUT_BOTTOM + CUT_REACH * 400 + 10,
    height: 400,
    overlap: 1,
  }), positions);
});

test('a figure whose cut ends a little above the region bottom is lowered onto it; others are not moved', () => {
  let { cut } = partial();
  let cuts = new Map([['torso', cut]]);
  assert.equal(bottomCutDrop(cuts, {
    edge: 300,
    height: 300,
  }), 300 - CUT_BOTTOM);
  assert.equal(bottomCutDrop(cuts, {
    edge: CUT_BOTTOM - 20,
    height: 300,
  }), 0, 'the region ends above the cut');
  assert.equal(bottomCutDrop(cuts, {
    edge: CUT_BOTTOM + CUT_REACH * 400 + 1,
    height: 400,
  }), 0, 'the cut ends far above the region bottom');
  assert.equal(bottomCutDrop(new Map(), {
    edge: 300,
    height: 300,
  }), 0, 'a full-body avatar');
});
