import Symbiote, { css } from '@symbiotejs/symbiote';

/** The subtitle view a player publishes: the current turn's words and the spoken one. */
export const NO_SUBTITLE = Object.freeze({
  turn: null,
  words: [],
  wordIndex: -1,
});

/**
 * `<robla-captions>`: the subtitle line of a `<robla-player>`, with the spoken word in a `<mark>`. It follows the
 * player whose `ctx` it shares (inside the player it needs none) and hides while the player's subtitles are off.
 */
export class RoblaCaptions extends Symbiote {
  init$ = {
    '*subtitle': NO_SUBTITLE,
    '*subtitlesOn': true,
  };

  /**
   * @param {typeof NO_SUBTITLE} view
   */
  showWords(view) {
    let nodes = view.words.flatMap((word, index) => {
      let node = document.createElement(index === view.wordIndex ? 'mark' : 'span');
      node.textContent = word;
      return index ? [
        document.createTextNode(' '),
        node,
      ] : [node];
    });
    this.replaceChildren(...nodes);
  }

  renderCallback() {
    this.setAttribute('aria-live', 'polite');
    this.sub('*subtitle', (view) => this.showWords(view));
    this.sub('*subtitlesOn', (on) => {
      this.hidden = !on;
    });
  }
}

RoblaCaptions.rootStyles = css`
  robla-captions {
    display: block;

    &[hidden] {
      display: none;
    }

    & mark {
      background: none;
      color: var(--robla-accent, #2b6cb0);
      font-weight: 600;
    }
  }
`;

RoblaCaptions.reg('robla-captions');
