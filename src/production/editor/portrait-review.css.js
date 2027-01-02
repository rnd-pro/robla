import { css } from '@symbiotejs/symbiote';

export default css`
  robla-avatar-editor {
    & robla-portrait-preview:not([hidden]) {
      display: flex;
      flex-direction: column;
      gap: var(--editor-gap);
      min-width: 0;

      & .pose-picker {
        display: flex;
        flex-wrap: wrap;
        gap: var(--sn-space-xs);

        & select {
          min-width: 0;
          flex: 1 1 76px;
        }
      }

      & .portrait-frame {
        min-height: 0;
        flex: 1;
        display: grid;
        place-items: center;
        container-type: size;
      }

      & canvas {
        width: min(100cqw, 100cqh);
        height: auto;
      }

      & span:empty {
        display: none;
      }
    }

    & robla-portrait-graph:not([hidden]) {
      --join: var(--sn-sys-on-surface-faint);
      display: grid;
      font-size: var(--sn-text-sm);
      padding: var(--editor-gap);
      text-align: center;
      gap: var(--sn-space-xs);

      & header {
        text-align: left;
        font-weight: 600;
      }

      & .links:not([hidden]) {
        display: flex;
        gap: var(--sn-space-xs);
        flex-wrap: wrap;
        justify-content: center;
        position: relative;
      }

      & .upstream::after, & .downstream::before {
        content: '↓';
        flex-basis: 100%;
        color: var(--join);
      }

      & button {
        color: inherit;
        background: var(--sn-sys-surface-raised);
        border: 1px solid var(--join);
        border-radius: var(--sn-space-xs);
        font: inherit;
        padding: var(--sn-space-xs);
        max-width: 100%;
        overflow-wrap: anywhere;
        cursor: pointer;

        &:is(:hover, :focus-visible) {
          outline: 1px solid var(--sn-sys-accent);
        }
      }

      & [data-state]::before {
        content: '● ';
        color: #dcaa53;
      }
      & [data-state='ready']::before {
        color: #5cba96;
      }
      & :is([data-state='failed'], [data-state='stale'], [data-state='blocked'])::before {
        color: #ef7866;
      }
      & .current {
        display: grid;
        justify-items: center;
        border: 1px solid var(--sn-sys-accent);
        padding: var(--editor-gap);
        gap: var(--sn-space-xs);
        overflow-wrap: anywhere;
      }
      & aside:not(:empty) {
        text-align: left;
        padding-block: var(--editor-gap);
      }
    }

    & robla-editor-graph details {
      & summary {
        font-weight: 600;
        cursor: pointer;
      }

      & article {
        margin-block-start: var(--sn-space-xs);
      }

      & article > div {
        color: var(--sn-sys-on-surface-faint);
        font-size: var(--sn-text-sm);
      }
    }

    & .portrait-captures {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 128px), 1fr));
      gap: var(--editor-gap);

      & a {
        color: inherit;
        text-decoration: none;
        font-size: var(--sn-text-sm);
        background: var(--sn-sys-surface-raised);
        padding: var(--editor-gap);
        display: grid;
        gap: var(--sn-space-xs);

        &:is(:hover, :focus-visible) {
          outline: 1px solid var(--sn-sys-accent);
        }
      }

      & img {
        width: 100%;
        height: clamp(70px, 11vh, 140px);
        object-fit: contain;
      }
    }
  }
`;
