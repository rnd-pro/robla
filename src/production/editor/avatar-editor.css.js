import { css } from '@symbiotejs/symbiote';

export default css`
  robla-avatar-editor {
    --editor-nav-width: calc(var(--sn-step-12) * 7);
    --editor-aside-width: calc(var(--sn-step-12) * 7);
    --editor-gap: var(--sn-space-sm);

    display: grid;
    grid-template-columns: var(--editor-nav-width) minmax(0, 1fr) var(--editor-aside-width);
    grid-template-rows: auto minmax(0, 1fr) auto;
    grid-template-areas:
      'header header header'
      'nav main aside'
      'footer footer footer';
    height: 100vh;
    background: var(--sn-sys-surface);
    color: var(--sn-sys-on-surface);
    font-family: var(--sn-font-ui, var(--sn-font));
    font-size: var(--sn-text-md);

    & h1 {
      margin: 0;
      font-size: var(--sn-text-xl);
    }

    & h2,
    & h3 {
      margin: 0 0 var(--editor-gap);
      font-size: var(--sn-text-sm);
      color: var(--sn-sys-on-surface-dim);
      text-transform: uppercase;
    }

    & ul,
    & ol,
    & dl {
      margin: 0 0 var(--sn-space-md);
      padding: 0;
      list-style: none;
    }

    & li {
      padding-block: var(--sn-space-xs);
    }

    & code {
      font-family: var(--sn-font-mono);
      font-size: var(--sn-text-sm);
      color: var(--sn-sys-accent);
    }

    & > header {
      grid-area: header;
      display: flex;
      align-items: center;
      gap: var(--sn-space-md);
      padding: var(--editor-gap) var(--sn-space-md);
      background: var(--sn-sys-surface-toolbar);
      border-bottom: 1px solid var(--sn-sys-outline-subtle);

      & small {
        margin-left: auto;
        color: var(--sn-sys-on-surface-faint);
      }
    }

    & > nav,
    & > aside {
      overflow: auto;
      padding: var(--sn-space-md);
      background: var(--sn-sys-surface-panel);
    }

    & > nav {
      grid-area: nav;
      border-right: 1px solid var(--sn-sys-outline-subtle);
    }

    & > aside {
      grid-area: aside;
      border-left: 1px solid var(--sn-sys-outline-subtle);

      & dl div {
        display: grid;
        grid-template-columns: 45% 1fr;
        gap: var(--editor-gap);
        padding-block: var(--sn-space-xs);
      }

      & dt {
        color: var(--sn-sys-on-surface-dim);
      }

      & dd {
        margin: 0;
        overflow-wrap: anywhere;
      }

      & ol li {
        display: flex;
        gap: var(--editor-gap);
        align-items: center;
      }

      & sn-field {
        margin-block-end: var(--editor-gap);
      }

      & li sn-button,
      & h2 + sn-button {
        margin-inline-start: var(--sn-space-xs);
      }

      & h2 + sn-button {
        margin: 0 0 var(--editor-gap);
      }

      & button[aria-pressed='true'] {
        background: var(--sn-sys-accent-container);
        color: var(--sn-sys-on-accent);
      }
    }

    & > main {
      grid-area: main;
      display: grid;
      grid-template: minmax(0, 1fr) / minmax(0, 1fr);
      min-height: 0;
      padding: var(--sn-space-md);

      & > * {
        grid-area: 1 / 1;
        min-height: 0;
      }

      & robla-avatar {
        height: 100%;
        justify-self: center;
      }

      & p {
        align-self: center;
        justify-self: center;
        color: var(--sn-sys-on-surface-dim);
      }
    }

    & > footer {
      grid-area: footer;
      display: flex;
      align-items: center;
      gap: var(--sn-space-md);
      padding: var(--editor-gap) var(--sn-space-md);
      background: var(--sn-sys-surface-toolbar);
      border-top: 1px solid var(--sn-sys-outline-subtle);

      & h2,
      & ul {
        margin: 0;
      }

      & ul {
        display: flex;
        gap: var(--sn-space-md);
      }
    }

    & [hidden] {
      display: none;
    }
  }
`;
