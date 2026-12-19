import { css } from '@symbiotejs/symbiote';

/** `<robla-studio-viewport>` on the editor's tokens (avatar-editor.css.js), with fallbacks for a page of its own. */
export default css`
  robla-studio-viewport {
    --studio-guide: color-mix(in srgb, var(--sn-sys-accent) 70%, transparent);
    --studio-guide-faint: color-mix(in srgb, var(--sn-sys-on-surface) 35%, transparent);

    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    height: 100%;
    min-height: 0;
    background: var(--sn-sys-surface);

    & .toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--sn-space-xs);
      padding: var(--sn-space-xs) var(--sn-space-sm);
      font-size: var(--sn-text-sm);

      & .zoom,
      & .compare-controls {
        display: inline-flex;
        align-items: center;
        gap: var(--sn-space-xs);
      }

      & .zoom output {
        min-width: 4.5ch;
        color: var(--sn-sys-on-surface-dim);
        font-family: var(--sn-font-mono);
        font-size: var(--sn-text-xs);
        text-align: center;
      }

      & input[type='range'] {
        width: calc(var(--sn-step-12) * 3);
      }
    }

    & .area {
      position: relative;
      min-height: 0;
      overflow: hidden;
      outline-offset: -2px;
      touch-action: none;
      background: var(--sn-sys-surface-sunken);

      &[background='checker'] {
        background: repeating-conic-gradient(var(--checker-light, var(--sn-sys-surface-raised)) 0 25%, var(--checker-dark, var(--sn-sys-surface-sunken)) 0 50%) 0 0 / var(--checker-size, var(--sn-step-6)) var(--checker-size, var(--sn-step-6));
      }

      &[background='light'] {
        background: #fff;
      }

      &[background='dark'] {
        background: #111;
      }
    }

    & .content {
      position: absolute;
      top: 0;
      left: 0;
      transform-origin: 0 0;

      & > :not(.compare, .guides) {
        width: 100%;
        height: 100%;
      }

      & .compare {
        position: absolute;
        inset: 0;
        display: none;
        width: 100%;
        height: 100%;
        object-fit: fill;
        pointer-events: none;
      }

      &[compare='overlay'] .compare {
        display: block;
        opacity: 0.5;
      }

      &[compare='difference'] .compare {
        display: block;
        mix-blend-mode: difference;
      }

      &[compare='swipe'] {
        --split: 50%;

        & .compare {
          display: block;
          clip-path: inset(0 calc(100% - var(--split)) 0 0);
        }

        &::after {
          content: '';
          position: absolute;
          top: 0;
          bottom: 0;
          left: var(--split);
          width: 2px;
          background: var(--sn-sys-accent);
          pointer-events: none;
        }
      }

      & .guides {
        position: absolute;
        inset: 0;
        display: none;
        pointer-events: none;

        & span {
          position: absolute;
          box-sizing: border-box;
        }

        & .third {
          border: 0 solid var(--studio-guide-faint);

          &.v1,
          &.v2 {
            top: 0;
            bottom: 0;
            border-left-width: 1px;
          }

          &.v1 {
            left: calc(100% / 3);
          }

          &.v2 {
            left: calc(200% / 3);
          }

          &.h1,
          &.h2 {
            left: 0;
            right: 0;
            border-top-width: 1px;
          }

          &.h1 {
            top: calc(100% / 3);
          }

          &.h2 {
            top: calc(200% / 3);
          }
        }

        & .centre {
          border: 0 dashed var(--studio-guide);

          &.v {
            top: 0;
            bottom: 0;
            left: 50%;
            border-left-width: 1px;
          }

          &.h {
            top: 50%;
            left: 0;
            right: 0;
            border-top-width: 1px;
          }
        }

        & .safe {
          border: 1px dashed var(--studio-guide);
        }
      }

      &[data-guides] .guides {
        display: block;
      }
    }

    &:is([data-space], [data-pan-mode]) .area {
      cursor: grab;
    }

    &[data-panning] .area {
      cursor: grabbing;
    }

    &:fullscreen {
      width: 100vw;
      height: 100vh;
    }
  }
`;
