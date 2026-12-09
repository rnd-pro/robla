import Symbiote, { html, css } from '@symbiotejs/symbiote';
import { ROBLA_LOGO_DEFAULTS, ROBLA_LOGO_VIEWBOX, createRoblaLogoController } from '../logo/index.js';

const DESIGN_ATTRIBUTES = {
  mode: String,
  tilt: Number,
  jitter: Number,
  air: Number,
  gap: Number,
};

/**
 * `<robla-logo>`: the dynamic robla logo. Design settings come from the `mode`, `tilt`, `jitter`, `air` and
 * `gap` attributes (see `ROBLA_LOGO_DEFAULTS`), `no-intro` skips the intro, and `label-logo` names the image.
 */
export class RoblaLogo extends Symbiote {
  init$ = {
    '@label-logo': '',
  };

  /** The design on show: `{ letters: [{ char, face, strong, ... }] }`. */
  get design() {
    return this.controller?.design ?? null;
  }

  /**
   * Picks and shows a new random design (with the intro unless `no-intro`).
   * @param {{ intro?: boolean }} [options]
   */
  next(options) {
    return this.controller.next(options);
  }

  /**
   * Shows a given design.
   * @param {object} design
   * @param {{ intro?: boolean }} [options]
   */
  show(design, options) {
    return this.controller.show(design, options);
  }

  designSettings() {
    let settings = {};
    for (let [name, parse] of Object.entries(DESIGN_ATTRIBUTES)) {
      let value = this.getAttribute(name);
      settings[name] = value === null ? ROBLA_LOGO_DEFAULTS[name] : parse(value);
    }
    return settings;
  }

  renderCallback() {
    this.controller = createRoblaLogoController(this.ref.svg, {
      ...this.designSettings(),
      intro: !this.hasAttribute('no-intro'),
    });
    for (let name of Object.keys(DESIGN_ATTRIBUTES)) {
      this.sub(name, () => this.controller.update(this.designSettings()), false);
    }
  }

  destroyCallback() {
    this.controller.destroy();
  }
}

RoblaLogo.bindAttributes(Object.fromEntries(Object.keys(DESIGN_ATTRIBUTES).map((name) => [
  name,
  name,
])));

RoblaLogo.template = html`
  <svg ref="svg" viewBox="${ROBLA_LOGO_VIEWBOX}" role="img" ${{'@aria-label': '@label-logo'}}></svg>
`;

RoblaLogo.rootStyles = css`
  robla-logo {
    display: block;

    & svg {
      display: block;
      width: 100%;
      height: auto;
    }
  }
`;

RoblaLogo.reg('robla-logo');
