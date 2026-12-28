import { css } from '@symbiotejs/symbiote';

/** The Scene workspace's panels, on the editor's tokens (avatar-editor.css.js). */
export default css`
  robla-avatar-editor {
    & :is(robla-scene-inspector, robla-scene-assets) {
      display: block;
      height: 100%;
      box-sizing: border-box;
      overflow: auto;
      padding: var(--editor-pad);

      & h2 {
        color: var(--sn-sys-on-surface);
        font-family: var(--sn-font-mono);
        text-transform: none;
      }

      & li {
        display: flex;
        align-items: start;
        justify-content: space-between;
        gap: var(--editor-gap);
        overflow-wrap: anywhere;

        & sn-button {
          flex: none;
        }
      }

      & small {
        color: var(--sn-sys-on-surface-faint);
      }

      & .actions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--editor-gap);
        margin-block: var(--editor-gap);
      }

      & [data-severity] {
        flex: none;
        font-family: var(--sn-font-mono);
        font-size: var(--sn-text-sm);
      }

      & [data-severity='blocking'] {
        color: var(--sn-sys-danger, var(--sn-sys-accent));
      }

      & [data-severity='advisory'] {
        color: var(--sn-sys-on-surface-faint);
      }
    }

    & robla-scene-inspector .fields,
    & robla-scene-assets .origin {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
      align-items: center;
      gap: var(--sn-space-xs) var(--editor-gap);
      margin-block-end: var(--editor-gap);
      font-size: var(--sn-text-sm);

      & label {
        display: contents;
      }

      & span {
        color: var(--sn-sys-on-surface-dim);
      }

      & :is(input, select) {
        min-width: 0;
        box-sizing: border-box;
        padding: var(--sn-space-xs) var(--sn-space-sm);
        border: 1px solid var(--sn-sys-outline, var(--sn-sys-surface-sunken));
        border-radius: var(--sn-radius-sm, 0);
        background: var(--sn-sys-surface-sunken);
        color: var(--sn-sys-on-surface);
        font: inherit;
      }

      & [data-flag] input {
        justify-self: start;
      }

      & label > div {
        display: flex;
        align-items: center;
        gap: var(--sn-space-xs);
        min-width: 0;
      }

      & input[type='range'] {
        flex: 1;
        min-width: 0;
        padding: 0;
        border: 0;
        background: none;
        accent-color: var(--sn-sys-primary, currentColor);
      }

      & output {
        min-width: 4ch;
        text-align: end;
        font-variant-numeric: tabular-nums;
        color: var(--sn-sys-on-surface-dim);
      }
    }

    & robla-scene-assets sn-file-upload {
      display: block;
      margin-block: var(--editor-gap);
    }

    & robla-scene-layers {
      --sn-empty-state-height: auto;

      display: flex;
      flex-direction: column;
      height: 100%;

      & sn-tree-panel {
        flex: 1;
        min-height: 0;
      }
    }

    & robla-scene-stage {
      display: grid;
      grid-template-rows: auto minmax(0, 1fr);
      height: 100%;

      & .toolbar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--editor-gap);
        padding: var(--editor-gap);
        font-size: var(--sn-text-sm);

        & .status {
          flex: 1;
          min-width: 0;
          overflow: hidden;
          color: var(--sn-sys-on-surface-faint);
          text-align: end;
          text-overflow: ellipsis;
          white-space: nowrap;

          &:is([data-state='dirty'], [data-state='saving']) {
            color: var(--sn-sys-accent);
          }

          &[data-state='failed'] {
            color: var(--sn-sys-danger, var(--sn-sys-accent));
          }
        }
      }

      & .area {
        display: grid;
        place-items: center;
        min-height: 0;
        padding: var(--editor-gap);
        container-type: size;
      }

      & .empty {
        display: grid;
        justify-items: center;
        gap: var(--editor-gap);

        & sn-progress-bar {
          width: calc(var(--sn-step-12) * 4);
        }
      }

      & .frame {
        --stage-aspect: 16 / 9;

        position: relative;
        aspect-ratio: var(--stage-aspect);
        width: min(100cqw, calc(100cqh * (var(--stage-aspect))));
        max-height: 100cqh;
        overflow: clip;
        touch-action: none;

        & .stage-overlays {
          position: absolute;
          pointer-events: none;

          & .sounds button {
            pointer-events: auto;
          }
        }

        & canvas {
          display: block;
          width: 100%;
          height: 100%;
          background: var(--sn-sys-surface-sunken);
        }

        & :is(.safe, .selection) {
          position: absolute;
          box-sizing: border-box;
          pointer-events: none;
        }

        & .safe {
          border: 1px dashed var(--sn-sys-on-surface-faint);
        }

        & .selection {
          outline: 2px solid var(--sn-sys-accent);
        }

        & .sounds button {
          position: absolute;
          display: grid;
          place-items: center;
          width: var(--sn-button-min-height);
          height: var(--sn-button-min-height);
          padding: 0;
          translate: -50% -50%;
          border: 1px solid var(--sn-sys-on-surface-faint);
          border-radius: var(--sn-radius-full);
          background: var(--sn-sys-surface);
          color: var(--sn-sys-on-surface);
          cursor: grab;

          &[data-selected] {
            border-color: var(--sn-sys-accent);
            color: var(--sn-sys-accent);
          }
        }

        & sn-progress-bar {
          position: absolute;
          inset: 0 0 auto;
        }
      }
    }

    & robla-scene-timeline {
      --sn-empty-state-height: auto;

      position: relative;
      display: flex;
      flex-direction: column;
      height: 100%;

      & sn-timeline-editor {
        flex: 1;
        min-height: 0;
      }

      & .ruler {
        position: absolute;
        z-index: 5;
        pointer-events: none;
      }
    }

    /* The avatar viewport's progress bar runs along the top of the view it covers. */
    & robla-editor-viewport .stage > sn-progress-bar {
      align-self: start;
    }

    /* The editor's bars are always indeterminate; the library drops the attribute on connect and leaves the fill at 0 px. */
    & sn-progress-bar .sn-progress-bar-fill {
      position: absolute;
      left: -50%;
      width: 50% !important;
      height: 100%;
      animation: sn-progress-bar-indet var(--sn-transition-slow, 1.2s) infinite linear;

      @media (prefers-reduced-motion: reduce) {
        animation-duration: var(--sn-animation-duration-slower, 2.5s);
      }
    }
  }
`;
