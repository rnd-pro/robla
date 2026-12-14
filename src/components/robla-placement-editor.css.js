import { css } from '@symbiotejs/symbiote';

export default css`
  robla-placement-editor {
    display: flex;
    flex-direction: column;
    gap: var(--sn-space-sm);

    & sn-segmented-control {
      --sn-segmented-padding: var(--sn-step-1) var(--sn-step-2);

      flex-wrap: wrap;
    }

    & h4 {
      margin: var(--sn-space-sm) 0 0;
      font-size: var(--sn-text-sm);
    }

    & label {
      display: grid;
      grid-template-columns: 35% minmax(0, 1fr) calc(var(--sn-step-12) * 1.5);
      align-items: center;
      gap: var(--sn-space-sm);
      font-size: var(--sn-text-sm);
    }

    & output {
      text-align: end;
      font-family: var(--sn-font-mono);
      color: var(--sn-sys-on-surface-dim);
    }

    & section {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: var(--sn-space-sm);

      &[data-comparing] {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }

    & figure {
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: var(--sn-step-1);

      &[hidden] {
        display: none;
      }

      & > div {
        position: relative;
        overflow: hidden;
        aspect-ratio: var(--frame-ratio, 390 / 844);
        border: 1px solid var(--sn-sys-outline);
        border-radius: var(--sn-radius-xs);
        background: var(--sn-sys-surface-raised);

        /* The UI around the free region: above it, below it and beside it. */
        &::before,
        &::after {
          content: '';
          position: absolute;
          inset-inline: 0;
          z-index: 1;
          background: color-mix(in oklab, var(--sn-sys-on-surface) 18%, transparent);
          pointer-events: none;
        }

        &::before {
          top: 0;
          height: var(--free-top, 0);
        }

        &::after {
          bottom: 0;
          height: var(--free-bottom, 0);
          inset-inline-end: var(--free-right, 0);
        }

      }

      /* The eye target, dashed; the eyes, solid; the head clearance, dotted. */
      & i {
        position: absolute;
        inset-inline: 0;
        z-index: 2;
        border-top: 1px dashed var(--sn-sys-on-surface);
        pointer-events: none;

        &[data-line='target'] {
          top: var(--target, -10px);
        }

        &[data-line='eyes'] {
          top: var(--eyes, -10px);
          border-top: 1px solid var(--sn-sys-accent);
        }

        &[data-line='limit'] {
          top: var(--limit, -10px);
          border-top-style: dotted;
        }
      }

      & robla-avatar {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
      }
    }

    & figcaption {
      font-family: var(--sn-font-mono);
      font-size: var(--sn-text-xs, var(--sn-text-sm));
      color: var(--sn-sys-on-surface-dim);
    }

    & footer {
      display: flex;
      flex-wrap: wrap;
      gap: var(--sn-space-sm);
    }

    & [hidden] {
      display: none;
    }
  }
`;
