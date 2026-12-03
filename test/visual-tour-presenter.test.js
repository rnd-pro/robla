import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { parseHTML } from 'linkedom';

import { createTourPresenter } from '../src/player/visual/index.js';

function page() {
  const { document } = parseHTML(`<!doctype html><html><body>
    <article data-tour="article.a">Alpha</article>
    <button data-tour="btn.go">Go</button>
  </body></html>`);
  const scrolls = [];
  for (const el of document.querySelectorAll('[data-tour]')) {
    el.getBoundingClientRect = () => ({ left: 10, top: 10, width: 100, height: 40, right: 110, bottom: 50 });
    el.scrollIntoView = (options) => scrolls.push([el.getAttribute('data-tour'), options]);
  }
  return { document, scrolls };
}

describe('createTourPresenter', () => {
  it('scrolls the target into view for scroll cues', () => {
    const { document, scrolls } = page();
    const presenter = createTourPresenter({ document, onError: () => {} });
    presenter.perform({ kind: 'interaction:scroll', cellId: 's1', targetId: 'article.a', cue: {} });
    assert.deepEqual(scrolls, [['article.a', { block: 'center', behavior: 'smooth' }]]);
    presenter.destroy();
  });

  it('draws the cursor overlay for frame, click and marker cues without throwing', () => {
    const { document } = page();
    const errors = [];
    const presenter = createTourPresenter({ document, onError: (error) => errors.push(error) });
    presenter.perform({ kind: 'focus:frame', cellId: 'f1', targetId: 'article.a', cue: {} });
    presenter.perform({ kind: 'interaction:click', cellId: 'c1', targetId: 'btn.go', cue: {} });
    presenter.perform({
      kind: 'annotation',
      cellId: 'a1',
      targetId: 'article.a',
      cue: { annotation: { marker: 'underline', intent: 'emphasize' } },
    });
    presenter.clear();
    assert.ok(document.querySelector('.robla-presenter-cursor'), 'the cursor overlay exists');
    assert.deepEqual(errors, [], 'the attention controller accepts these cues');
    presenter.destroy();
  });

  it('leaves navigation to the host and ignores unknown targets', () => {
    const { document, scrolls } = page();
    const presenter = createTourPresenter({ document, onError: () => {} });
    presenter.perform({ kind: 'interaction:navigate', cellId: 'n1', targetId: 'article.a', cue: {} });
    presenter.perform({ kind: 'focus:frame', cellId: 'f2', targetId: 'missing.target', cue: {} });
    assert.deepEqual(scrolls, []);
    presenter.destroy();
  });
});
