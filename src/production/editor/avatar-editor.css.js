import { css } from '@symbiotejs/symbiote';

export default css`
  robla-avatar-editor {
    --editor-gap: var(--sn-space-sm);
    --editor-pad: var(--sn-space-md);
    --checker-light: var(--sn-sys-surface-raised);
    --checker-dark: var(--sn-sys-surface-sunken);
    --checker-size: var(--sn-step-6);

    display: grid;
    grid-template-rows: auto auto minmax(0, 1fr);
    height: 100vh;
    background: var(--sn-sys-surface);
    color: var(--sn-sys-on-surface);
    font-family: var(--sn-font-ui, var(--sn-font));
    font-size: var(--sn-text-md);

    & > header {
      display: flex;
      align-items: center;
      gap: var(--editor-gap);
      padding: var(--editor-gap) var(--editor-pad);
      background: var(--sn-sys-surface-toolbar);

      & .material-symbols-outlined {
        color: var(--sn-sys-accent);
      }

      & strong,
      & span {
        white-space: nowrap;
      }

      & span:not(.material-symbols-outlined) {
        color: var(--sn-sys-on-surface-dim);
      }

      & small {
        min-width: 0;
        margin-inline-start: auto;
        overflow: hidden;
        color: var(--sn-sys-warning, var(--sn-sys-accent));
        font-family: var(--sn-font-mono);
        text-overflow: ellipsis;
        white-space: nowrap;

        &[data-writable] {
          color: var(--sn-sys-on-surface-faint);
        }
      }
    }

    & panel-layout {
      min-height: 0;
    }

    & h2,
    & h3 {
      margin: 0 0 var(--editor-gap);
      color: var(--sn-sys-on-surface-dim);
      font-size: var(--sn-text-sm);
      text-transform: uppercase;
    }

    & h3 {
      margin-block-start: var(--sn-space-md);
    }

    & ul,
    & ol,
    & dl {
      margin: 0;
      padding: 0;
      list-style: none;
    }

    & li {
      padding-block: var(--sn-space-xs);
    }

    & p {
      margin: 0;
      color: var(--sn-sys-on-surface-faint);
      font-size: var(--sn-text-sm);
    }

    & code {
      color: var(--sn-sys-accent);
      font-family: var(--sn-font-mono);
      font-size: var(--sn-text-sm);
    }

    & :is(robla-editor-passport, robla-editor-stages, robla-editor-catalog, robla-editor-snapshots, robla-editor-inspector) {
      display: block;
      height: 100%;
      box-sizing: border-box;
      overflow: auto;
      padding: var(--editor-pad);
    }

    & robla-editor-layers {
      --sn-empty-state-height: auto;

      display: flex;
      flex-direction: column;
      height: 100%;

      & sn-tree-panel {
        flex: 1;
        min-height: 0;
      }
    }

    & robla-editor-viewport {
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

        & select {
          max-width: calc(var(--sn-step-12) * 6);
        }
      }

      & .stage {
        display: grid;
        grid-template: minmax(0, 1fr) / minmax(0, 1fr);
        min-height: 0;
        padding: var(--editor-gap);

        & > * {
          grid-area: 1 / 1;
          min-height: 0;
        }

        & robla-avatar {
          height: 100%;
          justify-self: center;
        }

        & > p {
          align-self: center;
          justify-self: center;
        }
      }

      & .stage :is(robla-layer-viewport, robla-avatar) canvas {
        background: repeating-conic-gradient(var(--checker-light) 0 25%, var(--checker-dark) 0 50%) 0 0 / var(--checker-size) var(--checker-size);
      }

      & .stage[background='light'] :is(robla-layer-viewport, robla-avatar) canvas {
        background: #fff;
      }

      & .stage[background='dark'] :is(robla-layer-viewport, robla-avatar) canvas {
        background: #111;
      }
    }

    & robla-editor-passport {
      & header {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--editor-gap);
        margin-block-end: var(--editor-gap);

        & h2 {
          margin: 0;
          color: var(--sn-sys-on-surface);
          font-family: var(--sn-font-mono);
          text-transform: none;
        }
      }

      /* Itemize wraps each description item; the wrapper must not break the list's grid. */
      & sn-description-list > * {
        display: contents;
      }

      & sn-field {
        margin-block-end: var(--editor-gap);
      }

      & li {
        display: flex;
        align-items: start;
        justify-content: space-between;
        gap: var(--editor-gap);
        overflow-wrap: anywhere;
      }
    }

    & robla-editor-stages {
      & [data-status] {
        flex: none;
        color: var(--sn-sys-on-surface-faint);
        font-family: var(--sn-font-mono);
        font-size: var(--sn-text-sm);
      }

      & [data-status='PASSED'] {
        color: var(--sn-sys-success, var(--sn-sys-accent));
      }

      & :is([data-status='FAILED'], [data-status='BLOCKED']) {
        color: var(--sn-sys-danger, var(--sn-sys-accent));
      }

      & [data-status='AWAITING_OWNER'] {
        color: var(--sn-sys-accent);
      }
    }

    & robla-editor-snapshots {
      --sn-empty-state-height: auto;

      & > div {
        margin-block-start: var(--editor-gap);
      }
    }

    /* The tree hides a leaf's toggle by visibility, so that it keeps its column. */
    & [hidden]:not(.sn-tree-toggle) {
      display: none;
    }
  }
`;
