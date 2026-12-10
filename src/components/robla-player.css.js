import { css } from '@symbiotejs/symbiote';

/**
 * Shadow styles of `<robla-player>`, themed by inherited custom properties: --robla-bg, --robla-fg, --robla-accent,
 * --robla-muted, --robla-radius, --robla-glow, --robla-panel-border, --robla-panel-backdrop,
 * --robla-panel-padding-block, --robla-panel-row-gap, --robla-button-border, --robla-step-bg, --robla-step-done,
 * --robla-step-active-border.
 */
export const playerStyles = css`
  :host {
    all: initial;
    display: block;
    font: 14px/1.4 system-ui, sans-serif;
  }

  [hidden] {
    display: none !important;
  }

  .panel {
    position: fixed;
    left: 50%;
    bottom: 16px;
    transform: translateX(-50%);
    z-index: 2147483001;
    display: grid;
    gap: 8px;
    box-sizing: border-box;
    width: min(720px, calc(100vw - 32px));
    padding: 12px 16px;
    border-radius: var(--robla-radius, 12px);
    background: var(--robla-bg, #fff);
    color: var(--robla-fg, #1a1a1a);
    box-shadow: 0 6px 24px rgb(0 0 0 / 18%);

    & robla-captions {
      min-height: 2.8em;
    }
  }

  :host([layout="inline"]) .panel {
    position: relative;
    left: auto;
    bottom: auto;
    transform: none;
    width: 100%;
  }

  button {
    padding: 4px 10px;
    border: var(--robla-button-border, 1px solid var(--robla-muted, #bbb));
    border-radius: 8px;
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  button:focus-visible,
  input:focus-visible {
    outline: 2px solid var(--robla-accent, #2b6cb0);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;

    & .transport,
    & .extras {
      display: contents;
    }

    & .cc {
      order: 1;
    }
  }

  .progress {
    flex: 1;
    accent-color: var(--robla-accent, #2b6cb0);
  }

  .time {
    min-width: 6em;
    color: var(--robla-muted, #777);
    font-variant-numeric: tabular-nums;
    text-align: right;
  }

  .steps,
  .step-caption {
    display: none;
  }

  :host([appearance="lesson"]) {
    & .panel {
      gap: var(--robla-panel-row-gap, 9px);
      padding: var(--robla-panel-padding-block, 12px) 14px;
      border: var(--robla-panel-border, 1px solid color-mix(in srgb, currentColor 12%, transparent));
      border-radius: var(--robla-radius, 22px);
      background: linear-gradient(var(--robla-glow, #f2c6bc), transparent 56%), var(--robla-bg, #f9f1ea);
      backdrop-filter: var(--robla-panel-backdrop, none);
    }

    & .actions {
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      grid-template-areas: 'speed transport extras';
      gap: 6px;
    }

    & .transport {
      grid-area: transport;
      display: flex;
      align-items: center;
      gap: 9px;

      & button {
        width: 38px;
        height: 38px;
        padding: 0;
        border-radius: 50%;
        font-size: 18px;
      }

      & .play {
        width: 54px;
        height: 54px;
        border: var(--robla-button-border, 2px solid var(--robla-accent, #a93830));
        color: var(--robla-accent, #a93830);
      }
    }

    & .extras {
      grid-area: extras;
      justify-self: end;
      display: flex;
      align-items: center;
      gap: 6px;
    }

    & .speed {
      grid-area: speed;
      justify-self: start;
      min-width: 50px;
      min-height: 34px;
    }

    & .progress,
    & .time {
      display: none;
    }

    & .steps {
      display: flex;
      gap: 4px;

      & button {
        flex: 1;
        min-width: 0;
        padding: 6px 0;
        border: 0;
        background: transparent;

        &::after {
          content: '';
          display: block;
          box-sizing: border-box;
          height: 8px;
          border: var(--robla-button-border, 0);
          border-radius: 5px;
          background: var(--robla-step-bg, transparent);
        }

        &[data-past]::after,
        &[aria-current="step"]::after {
          background: var(--robla-step-done, var(--robla-accent, #a93830));
        }

        &[aria-current="step"]::after {
          border: var(--robla-step-active-border, 3px solid currentColor);
        }
      }
    }

    & .step-caption {
      display: block;
      font-weight: 600;
      text-align: center;
    }
  }

  :host([hide~="previous"]) .previous,
  :host([hide~="play"]) .play,
  :host([hide~="next"]) .next,
  :host([hide~="details"]) .details,
  :host([hide~="cc"]) .cc,
  :host([hide~="progress"]) :is(.progress, .steps),
  :host([hide~="time"]) :is(.time, .step-caption),
  :host([hide~="speed"]) .speed,
  :host([hide~="subtitles"]) robla-captions {
    display: none !important;
  }
`;
