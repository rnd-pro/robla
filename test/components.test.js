import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SSR } from '@symbiotejs/symbiote/node/SSR.js';
import { createTourPlayer } from '../src/player/player.js';

const here = dirname(fileURLToPath(import.meta.url));
const project = JSON.parse(readFileSync(join(here, '../examples/minimal-tour/compiled.json'), 'utf8'));
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function fakeDriver() {
  let time = 0;
  let queue = [];
  return {
    now: () => time,
    requestFrame(callback) {
      queue.push(callback);
      return queue.length;
    },
    cancelFrame() {},
    advance(ms) {
      let end = time + ms;
      while (time < end) {
        time = Math.min(end, time + 16);
        let due = queue;
        queue = [];
        for (let callback of due) callback();
      }
    },
  };
}

describe('robla components', () => {
  before(async () => {
    await SSR.init();
    // linkedom dispatches only its own event objects.
    globalThis.CustomEvent = document.defaultView.CustomEvent;
    await import('../src/components/index.js');
  });

  after(() => SSR.destroy());

  it('drives the engine player from the panel and reflects its state with the page labels', async () => {
    let driver = fakeDriver();
    let element = document.createElement('robla-player');
    element.setAttribute('appearance', 'lesson');
    element.setAttribute('label-play', 'Play');
    element.setAttribute('label-pause', 'Pause');
    element.setAttribute('label-step', 'Step');
    document.body.append(element);
    element.player = createTourPlayer({
      project,
      driver,
      rate: 1,
    });
    await tick();
    let root = element.shadowRoot;
    let play = root.querySelector('.play');
    assert.equal(play.getAttribute('aria-label'), 'Play');
    assert.equal(root.querySelectorAll('.steps button').length, 2);
    assert.equal(root.querySelector('.step-caption').textContent, 'Step 1 / 2');

    let states = [];
    element.addEventListener('robla-state', (event) => states.push(event.detail.state.playing));
    play.click();
    driver.advance(1000);
    await tick();
    assert.equal(play.getAttribute('aria-label'), 'Pause');
    assert.deepEqual(states, [true]);

    root.querySelector('.next').click();
    await tick();
    assert.equal(root.querySelector('.step-caption').textContent, 'Step 2 / 2');
    element.remove();
  });

  it('shows the spoken word in captions sharing the player context and hides them with the CC toggle', async () => {
    let driver = fakeDriver();
    let element = document.createElement('robla-player');
    document.body.append(element);
    let captions = document.createElement('robla-captions');
    captions.setAttribute('ctx', element.getAttribute('ctx'));
    document.body.append(captions);
    element.player = createTourPlayer({
      project,
      driver,
      rate: 1,
    });
    element.player.play();
    driver.advance(7500);
    let { words, wordIndex } = element.player.subtitle();
    assert.equal(captions.querySelectorAll('span, mark').length, words.length);
    assert.equal(captions.querySelector('mark').textContent, words[wordIndex]);

    let toggles = [];
    element.addEventListener('robla-subtitles', (event) => toggles.push(event.detail.on));
    let cc = element.shadowRoot.querySelector('.cc');
    cc.click();
    assert.equal(captions.hidden, true);
    assert.equal(cc.getAttribute('aria-pressed'), 'false');
    assert.deepEqual(toggles, [false]);
    element.remove();
    captions.remove();
  });
});

it('names the item component of every list of the avatar inspector, so another Symbiote copy on the page cannot hold its tag', () => {
  for (let file of ['robla-avatar-inspector.js', 'robla-avatar-inspector-items.js']) {
    let source = readFileSync(join(here, '../src/components', file), 'utf8');
    let lists = source.match(/<[^>]*\bitemize=[^>]*>/g) ?? [];
    assert.ok(lists.length, file);
    for (let list of lists) assert.match(list, /\bitem-tag="[a-z-]+"/, `${file}: ${list}`);
  }
});
