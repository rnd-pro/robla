import { css } from '@symbiotejs/symbiote';

export default css`
  robla-avatar-editor {
    --editor-gap: var(--sn-space-sm);
    --editor-pad: var(--sn-space-md);
    --checker-light: var(--sn-sys-surface-raised);
    --checker-dark: var(--sn-sys-surface-sunken);
    --checker-size: var(--sn-step-6);
    --editor-topbar-size: calc(var(--sn-step-12) + var(--sn-step-4));
    /* The palette's default draws no outlines; a raised fill keeps buttons apart from the panel they sit on. */
    --sn-button-bg: var(--sn-sys-surface-overlay);

    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto auto minmax(0, 1fr);
    height: 100vh;
    background-color: var(--sn-sys-surface);
    /* The header and the tabs sit on one gradient, as in the Agent Portal shell. */
    background-image: linear-gradient(to bottom, var(--sn-sys-surface-raised), var(--sn-sys-surface));
    background-size: 100% calc(var(--editor-topbar-size) + var(--sn-tabs-height));
    background-repeat: no-repeat;
    color: var(--sn-sys-on-surface);
    font-family: var(--sn-font-ui, var(--sn-font));
    font-size: var(--sn-text-md);

    & > header {
      position: relative;
      display: flex;
      align-items: center;
      gap: var(--editor-gap);
      height: var(--editor-topbar-size);
      padding-inline: var(--sn-space-lg);

      & .brand {
        display: flex;
        padding: 0;
        border: 0;
        background: none;
        cursor: pointer;

        & robla-logo {
          --robla-logo-ink: var(--sn-sys-on-surface);
          --robla-logo-paper: var(--sn-sys-surface);

          width: calc(var(--sn-step-12) * 2.5);
        }
      }

      & .title {
        flex: 1;
        color: var(--sn-sys-on-surface-dim);
        font-size: var(--sn-text-md);
        font-weight: 600;
        white-space: nowrap;
      }

      & .place {
        position: absolute;
        left: 50%;
        display: flex;
        align-items: center;
        gap: var(--sn-space-xs);
        max-width: 36vw;
        overflow: hidden;
        color: var(--sn-sys-on-surface-dim);
        font-family: var(--sn-font-mono);
        font-size: var(--sn-text-xs);
        white-space: nowrap;
        transform: translateX(-50%);

        & > span:last-child {
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        & .material-symbols-outlined {
          font-size: var(--sn-text-sm);
        }

        @media (width < 960px) {
          display: none;
        }
      }

      & small {
        min-width: 0;
        max-width: 20vw;
        overflow: hidden;
        color: var(--sn-sys-warning, var(--sn-sys-accent));
        font-family: var(--sn-font-mono);
        font-size: var(--sn-text-xs);
        text-overflow: ellipsis;
        white-space: nowrap;

        &[data-writable] {
          color: var(--sn-sys-on-surface-faint);
        }
      }

      & cascade-theme-widget {
        flex: none;
      }
    }

    & > .workspace {
      display: flex;
      min-height: 0;

      & panel-layout {
        flex: 1;
        min-width: 0;
      }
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

    & :is(robla-editor-passport, robla-editor-stages, robla-editor-catalog, robla-editor-snapshots, robla-editor-inspector, robla-editor-settings, robla-editor-tours, robla-editor-perform, robla-editor-issues, robla-editor-changes) {
      display: block;
      height: 100%;
      box-sizing: border-box;
      overflow: auto;
      padding: var(--editor-pad);
    }

    & :is(robla-editor-rehearsal, robla-editor-graph) {
      display: grid;
      gap: var(--editor-gap);
    }

    & robla-editor-graph {
      grid-template-columns: minmax(0, 1fr);
      align-content: start;
      height: 100%;
      overflow: auto;
      padding: var(--editor-pad);
      box-sizing: border-box;
      overflow-wrap: anywhere;

      & .actions {
        display: flex;
        flex-wrap: wrap;
        position: sticky;
        top: 0;
        z-index: 1;
        padding-block: var(--editor-gap);
        gap: var(--editor-gap);
        background: var(--sn-sys-surface);
      }

      & article {
        padding: var(--editor-gap);
        border-inline-start: 2px solid var(--sn-sys-accent);
        background: var(--sn-sys-surface-raised);

        &[data-open] {
          border-color: var(--sn-sys-on-surface-faint);
        }
      }

      & label {
        display: grid;
        min-width: 0;
        gap: var(--sn-space-xs);
      }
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
        --view-scale: 1;

        display: grid;
        grid-template: minmax(0, 1fr) / minmax(0, 1fr);
        min-height: 0;
        overflow: auto;
        padding: var(--editor-gap);

        & > * {
          grid-area: 1 / 1;
          min-height: 0;
        }

        & :is(robla-layer-viewport, robla-avatar, robla-portrait-preview) {
          width: calc(100% * var(--view-scale));
          height: calc(100% * var(--view-scale));
          place-self: safe center;
        }

        & > p {
          align-self: center;
          justify-self: center;
        }
      }

      & .stage :is(robla-layer-viewport, robla-avatar, robla-portrait-preview) canvas {
        background: repeating-conic-gradient(var(--checker-light) 0 25%, var(--checker-dark) 0 50%) 0 0 / var(--checker-size) var(--checker-size);
      }

      & .stage[background='light'] :is(robla-layer-viewport, robla-avatar, robla-portrait-preview) canvas {
        background: #fff;
      }

      & .stage[background='dark'] :is(robla-layer-viewport, robla-avatar, robla-portrait-preview) canvas {
        background: #111;
      }
    }

    & robla-editor-passport {
      @container layout-panel (max-width: 280px) {
        --sn-description-list-columns: minmax(0, 1fr);
        --sn-description-list-gap-y: var(--sn-space-xs);
      }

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
    }

    /* Findings, decisions, phrases and issues: a line of text with its action. */
    & :is(robla-editor-passport, robla-editor-tours, robla-editor-perform, robla-editor-issues, robla-editor-changes, robla-editor-import, robla-editor-quality, robla-editor-handoffs) {
      & sn-field {
        margin-block-end: var(--editor-gap);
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
    }

    & :is(robla-editor-tours, robla-editor-issues, robla-editor-changes, robla-editor-quality, robla-editor-handoffs) {
      & .link {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--editor-gap);
        margin-block-end: var(--editor-gap);

        & sn-field {
          flex: 1;
          margin: 0;
        }
      }

      & [data-severity] {
        font-family: var(--sn-font-mono);
        font-size: var(--sn-text-sm);
      }

      & [data-severity='blocking'] {
        color: var(--sn-sys-danger, var(--sn-sys-accent));
      }

      & :is([data-severity='advisory'], [data-severity='waived']) {
        color: var(--sn-sys-on-surface-faint);
      }
    }

    & robla-editor-changes {
      overflow-wrap: anywhere;
      line-height: 1.4;

      & > p:first-child {
        color: var(--sn-sys-on-surface);
        white-space: pre-line;
      }

      & .link {
        margin-block-start: var(--editor-gap);

        & sn-field {
          min-width: 0;
          flex: 1 1 9rem;
        }

        & input {
          min-width: 0;
          width: 100%;
          box-sizing: border-box;
        }
      }

      & li, & li > span + span {
        flex-wrap: wrap;
      }

      & li > span + span {
        display: flex;
        gap: var(--sn-space-xs);
      }

      & > small {
        display: block;
        margin-block-start: var(--editor-pad);
        color: var(--sn-sys-on-surface-dim);
      }
    }

    /* The problem pixels of a variant: before and after side by side, the marks laid over each. */
    & robla-editor-quality {
      & section > header {
        display: flex;
        justify-content: space-between;
        gap: var(--editor-gap);
      }

      & .compare {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: var(--editor-gap);
        margin-block-end: var(--editor-gap);

        &:not([data-marks='true']) .marks {
          display: none;
        }
      }

      & figure {
        position: relative;
        margin: 0;
        background: repeating-conic-gradient(var(--checker-light) 0 25%, var(--checker-dark) 0 50%) 0 0 / var(--checker-size) var(--checker-size);

        & img {
          display: block;
          width: 100%;
          image-rendering: pixelated;
        }

        & .marks {
          position: absolute;
          inset: 0;
          opacity: 0.8;
        }
      }
    }

    & robla-editor-handoffs {
      & li img {
        display: block;
        max-width: 100%;
        margin-block: var(--editor-gap);
      }

      & .responses {
        display: block;
        white-space: pre-line;
      }

      & [data-state='accepted'] {
        color: var(--sn-sys-on-surface-faint);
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

    & robla-editor-settings {
      & label {
        display: grid;
        grid-template-columns: 1fr auto;
        gap: var(--sn-space-xs);
        margin-block-end: var(--editor-pad);

        & sn-slider {
          grid-column: 1 / -1;
        }
      }

      & output {
        color: var(--sn-sys-on-surface-dim);
        font-family: var(--sn-font-mono);
        font-size: var(--sn-text-sm);
      }
    }

    & :is(robla-editor-settings, robla-editor-perform) .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--editor-gap);
      margin-block-start: var(--editor-gap);
    }

    /* The tree hides a leaf's toggle by visibility, so that it keeps its column. */
    & [hidden]:not(.sn-tree-toggle) {
      display: none;
    }
  }
`;
