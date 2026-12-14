// The Studio's asset cards and filters, viewport arithmetic and anatomical layer groups.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { assetCards, cardOfPayload, dragPayload, filterCards, offeredFilters } from '../src/production/editor/studio/studio-assets-model.js';
import { groupOf, hiddenAfter, layerGroupItems, soloOf } from '../src/production/editor/studio/studio-layer-groups.js';
import { clampScale, contentPoint, fitView, keepInView, panBy, VIEW_LIMITS, zoomAt } from '../src/production/editor/studio/studio-view-math.js';

let scene = {
  doc: {
    assets: [
      {
        id: 'sky',
        src: 'layers/sky.webp',
        width: 1672,
        height: 941,
        origin: 'generated',
        variants: [
          {
            src: 'layers/sky-half.webp',
            width: 836,
            height: 471,
          },
        ],
      },
      {
        id: 'card',
        src: 'layers/card.png',
        width: 160,
        height: 90,
        origin: 'placeholder',
      },
    ],
    layers: [
      {
        id: 'sky',
        asset: 'sky',
      },
      {
        id: 'sky-2',
        asset: 'sky',
      },
    ],
    actors: [
      {
        id: 'crow',
        avatar: 'clay-crow-01',
      },
    ],
  },
  files: [
    {
      file: 'layers/sky.webp',
      asset: 'sky',
      width: 1672,
      height: 941,
    },
    {
      file: 'layers/new plate.png',
      width: 10,
      height: 10,
    },
  ],
  avatars: [
    {
      source: 'scene',
      avatar: 'clay-crow-01',
      title: 'Clay Crow',
      src: 'avatars/clay-crow-01/avatar.json',
    },
    {
      source: 'character',
      avatar: 'clay-crow-01',
      character: 'crow',
    },
    {
      source: 'character',
      avatar: 'coffee-rocker',
      character: 'rocker',
    },
  ],
  filesUrl: '/w/clay/scene/',
};

test('asset cards: plates with their smallest variant, loose files and avatars offered once', () => {
  let cards = assetCards(scene, (entry) => entry.source);
  assert.deepEqual(cards.map(({ key, thumb, uses, action }) => [key, thumb, uses, action]), [
    ['plate:sky', '/w/clay/scene/layers/sky-half.webp', 2, 'place'],
    ['plate:card', '/w/clay/scene/layers/card.png', 0, 'place'],
    ['file:layers/new plate.png', '/w/clay/scene/layers/new%20plate.png', 0, 'register'],
    ['avatar:scene:clay-crow-01', '', 1, 'add'],
    ['avatar:character:coffee-rocker', '', 0, 'add'],
  ]);
  assert.deepEqual(assetCards({ doc: null }), []);
});

test('filters: kind, origin and words; only kinds and origins that some card has', () => {
  let cards = assetCards(scene);
  assert.deepEqual(offeredFilters(cards), {
    kinds: ['all', 'plate', 'file', 'avatar'],
    origins: ['generated', 'placeholder'],
  });
  assert.deepEqual(offeredFilters(cards.filter((card) => card.kind === 'plate')).kinds, ['plate']);
  assert.deepEqual(filterCards(cards, { kind: 'plate' }).map((card) => card.id), ['sky', 'card']);
  assert.deepEqual(filterCards(cards, { origin: 'generated' }).map((card) => card.id), ['sky']);
  assert.deepEqual(filterCards(cards, { text: 'CROW clay' }).map((card) => card.id), ['clay-crow-01']);
  assert.deepEqual(filterCards(cards, { text: '160x90' }).map((card) => card.id), ['card']);
  assert.equal(filterCards(cards, { text: 'nothing' }).length, 0);
});

test('a dragged card names itself and is found again on the drop', () => {
  let cards = assetCards(scene);
  assert.equal(cardOfPayload(dragPayload(cards[1]), cards), cards[1]);
  assert.equal(cardOfPayload('not json', cards), null);
});

test('fit, zoom around a point and pan', () => {
  let content = {
    width: 1600,
    height: 900,
  };
  let area = {
    width: 832,
    height: 600,
  };
  let fitted = fitView(content, area);
  assert.equal(fitted.scale, 0.5);
  assert.equal(fitted.x, 16);
  assert.equal(fitted.y, 75);
  let point = {
    x: 300,
    y: 200,
  };
  let under = contentPoint(fitted, point);
  let zoomed = zoomAt(fitted, 2, point);
  assert.equal(zoomed.scale, 1);
  assert.deepEqual(contentPoint(zoomed, point), under);
  assert.equal(clampScale(100), VIEW_LIMITS.max);
  assert.equal(zoomAt(fitted, 0.0001, point).scale, VIEW_LIMITS.min);
  assert.deepEqual(panBy(fitted, 10, -5), {
    scale: 0.5,
    x: 26,
    y: 70,
  });
  let lost = keepInView({
    scale: 1,
    x: 5000,
    y: -5000,
  }, content, area);
  assert.equal(lost.x, area.width - 48);
  assert.equal(lost.y, 48 - content.height);
});

test('rig layers grouped by anatomy, with visibility and solo', () => {
  let avatar = {
    layers: [
      {
        id: 'art.torso',
        order: 1,
      },
      {
        id: 'art.arm.l',
        order: 2,
      },
      {
        id: 'art.arm.l.front',
        order: 9,
      },
      {
        id: 'art.head',
        order: 5,
      },
      {
        id: 'art.eye.lids',
        order: 7,
      },
      {
        id: 'art.eyewear',
        order: 8,
      },
      {
        id: 'art.brow.r',
        order: 6,
      },
      {
        id: 'art.steam',
        order: 10,
        effect: {
          kind: 'steam',
        },
      },
      {
        id: 'art.mystery',
        order: 0,
      },
    ],
  };
  assert.equal(groupOf({ id: 'art.eyewear.lens' }), 'eyes');
  assert.equal(groupOf({ id: 'torso' }), 'torso');
  let labels = {
    groups: {
      head: 'Head',
    },
    hide: 'Hide',
    show: 'Show',
    solo: 'Solo',
    unsolo: 'Unsolo',
  };
  let items = layerGroupItems(avatar, ['art.head'], labels, (layer) => `/thumbs/${layer.id}.png`);
  assert.deepEqual(items.map((item) => [item.id, item.label, item.children.map((child) => child.label)]), [
    ['group:anatomy:head', 'Head', ['art.head']],
    ['group:anatomy:face', 'face', ['art.brow.r']],
    ['group:anatomy:eyes', 'eyes', ['art.eyewear', 'art.eye.lids']],
    ['group:anatomy:torso', 'torso', ['art.torso']],
    ['group:anatomy:arm', 'arm', ['art.arm.l.front', 'art.arm.l']],
    ['group:anatomy:effect', 'effect', ['art.steam']],
    ['group:anatomy:other', 'other', ['art.mystery']],
  ]);
  assert.equal(items[0].muted, true);
  assert.equal(items[0].children[0].thumb, '/thumbs/art.head.png');
  let solo = hiddenAfter(avatar, [], 'layer:art.head', 'solo');
  assert.equal(soloOf(avatar.layers, solo), 'art.head');
  assert.deepEqual(hiddenAfter(avatar, solo, 'layer:art.head', 'solo'), []);
  let armsHidden = hiddenAfter(avatar, [], 'group:anatomy:arm', 'visibility');
  assert.deepEqual(armsHidden.sort(), ['art.arm.l', 'art.arm.l.front']);
  assert.deepEqual(hiddenAfter(avatar, armsHidden, 'group:anatomy:arm', 'visibility'), []);
  assert.deepEqual(hiddenAfter(avatar, [], 'layer:art.torso', 'visibility'), ['art.torso']);
});
