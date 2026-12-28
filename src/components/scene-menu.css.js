import { css } from '@symbiotejs/symbiote';

export const sceneMenuStyles = css`
robla-scene-menu {
  position: absolute;
  inset: 0;
  z-index: 5;
  container-type: size;
  pointer-events: none;
  font: 500 14px/1.25 system-ui, sans-serif;
}

robla-scene-menu .menu-inset {
  --edge: clamp(4px, min(2cqw, 2cqh), 18px);
  --paper: #fffaf0;
  --ink: #1c1917;
  --glass: rgb(20 18 19 / 85%);
  --rim: 1px solid rgb(255 250 240 / 25%);
  --shadow: 0 2px 5px #0002, 0 8px 24px #0003;
  --blur: blur(18px) saturate(125%);
  --ease: 170ms cubic-bezier(.2, .75, .28, 1);
  position: absolute;
  inset: max(var(--edge), env(safe-area-inset-top))
    max(var(--edge), env(safe-area-inset-right))
    max(var(--edge), env(safe-area-inset-bottom))
    max(var(--edge), env(safe-area-inset-left));
  color: var(--paper);
  pointer-events: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-tap-highlight-color: transparent;

  & *,
  & *::before {
    box-sizing: border-box;
  }

  & [hidden] {
    display: none !important;
  }

  & button {
    display: flex;
    align-items: center;
    justify-content: center;
    flex: none;
    min-width: 44px;
    min-height: 44px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    color: inherit;
    background: transparent;
    font: 580 13px/1.2 system-ui, sans-serif;
    letter-spacing: -.01em;
    cursor: pointer;
    touch-action: manipulation;
    transition: background-color 120ms ease, color 120ms ease, box-shadow 120ms ease;
  }

  & button:disabled {
    opacity: .5;
    cursor: wait;
  }

  & button:focus-visible {
    outline: 2px solid var(--paper);
    outline-offset: 2px;
    box-shadow: 0 0 0 2px var(--ink);
  }

  & svg {
    flex: none;
    width: 22px;
    height: 22px;
    pointer-events: none;
  }

  & [data-action='toggle'] {
    touch-action: none;
    cursor: grab;
    -webkit-touch-callout: none;
  }

  & [data-action='toggle']:active {
    cursor: grabbing;
  }

  & [data-action='primary'],
  & .settings button[aria-pressed='true'] {
    color: var(--ink);
    background: var(--paper);
    box-shadow: 0 1px 5px #0003;
  }
}

/* Leave breathing room below the bottom controls, including above the gesture bar. */
robla-scene-menu:not([variant='side']) .menu-inset {
  bottom: max(clamp(min(16px, 5cqh), 3cqh, 24px), calc(env(safe-area-inset-bottom) + 8px));
}

robla-scene-menu .tray {
  position: absolute;
  display: flex;
  align-items: center;
  gap: 4px;
  pointer-events: auto;
  touch-action: manipulation;

  & button {
    width: 46px;
    height: 46px;
  }
}

/* Match the scene player. Keep the whole tray clickable while dimmed. */
robla-scene-menu[data-playing][data-open='false'] .tray:not([data-awake], :has(:focus-visible, :active)) {
  opacity: .32;
}

@media (prefers-reduced-motion: no-preference) {
  robla-scene-menu .tray {
    transition: opacity 260ms ease-out;
  }
}

robla-scene-menu:not([variant='fan']) :is(.tray, .tools),
robla-scene-menu[variant='fan'] .tray button:not([data-action='primary']),
robla-scene-menu .settings {
  background: var(--glass);
  border: var(--rim);
  box-shadow: var(--shadow);
  backdrop-filter: var(--blur);
}

robla-scene-menu:not([variant='fan']) :is(.tray, .tools) {
  padding: 4px;
  border-radius: 29px;
}

robla-scene-menu .tools {
  position: absolute;
  display: flex;
  gap: 3px;
}

robla-scene-menu[data-open='false'] .tools {
  visibility: hidden;
  pointer-events: none;
}

robla-scene-menu:not([variant='side'], [variant='fan']) {
  & .tray {
    bottom: 0;
    left: 50%;
    translate: -50% 0;
  }

  & .tools {
    bottom: calc(100% + 8px);
    left: 50%;
    translate: -50% 0;
    --enter: translateY(10px);
    width: max-content;
    max-width: calc(100cqw - 2 * var(--edge) - env(safe-area-inset-right) - env(safe-area-inset-left));
    justify-content: center;
    flex-wrap: wrap;
  }
}

robla-scene-menu[variant='side'] {
  & .tray {
    top: 50%;
    right: 0;
    flex-direction: column;
    translate: 0 -50%;
  }

  & .tools {
    top: 50%;
    right: calc(100% + 8px);
    translate: 0 -50%;
    flex-flow: column wrap-reverse;
    align-content: center;
    justify-content: center;
    height: max-content;
    max-height: calc(100cqh - 2 * var(--edge) - env(safe-area-inset-top) - env(safe-area-inset-bottom));
    --enter: translateX(10px);
  }
}

/* Put the grip at the outer corner. Reserve the centre for Play. */
robla-scene-menu[variant='fan'] {
  & .tray {
    right: 0;
    bottom: 0;
    gap: 7px;
    flex-direction: row-reverse;
    pointer-events: none;
  }

  & .tray button {
    width: 48px;
    height: 48px;
    pointer-events: auto;
    box-shadow: var(--shadow);
  }

  & .tools {
    --reach: max(112px, calc(36px * var(--steps)));
    right: 0;
    bottom: 0;
    width: 48px;
    height: 48px;
    display: block;
    pointer-events: none;
  }

  & .tools button {
    --angle: calc(90deg * var(--index) / var(--steps));
    position: absolute;
    inset: 0;
    translate: calc(-1 * var(--reach) * cos(var(--angle)))
      calc(-1 * var(--reach) * sin(var(--angle)));
    --enter: scale(.86);
  }
}

robla-scene-menu .tray:has(+ .settings:not([hidden])) {
  visibility: hidden;
}

robla-scene-menu .settings {
  position: absolute;
  z-index: 2;
  top: 50%;
  left: 50%;
  translate: -50% -50%;
  width: min(100%, 322px);
  max-height: 100%;
  padding: 6px 12px 14px;
  overflow: auto;
  overscroll-behavior: contain;
  pointer-events: auto;
  border-radius: 22px;
  --enter: translateY(6px);

  & .settings-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-inline: 4px -5px;
    font-size: 17px;
    letter-spacing: -.025em;
  }

  & .options {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 4px;
    min-width: 0;
    margin: 6px 0 0;
    padding: 0;
    border: 0;
  }

  & .options button {
    border-radius: 12px;
    background: #ffffff14;
    overflow-wrap: anywhere;
    padding: 5px;
  }

  & .options:has(> button:last-child:nth-of-type(odd)) button:first-of-type {
    grid-column: 1 / -1;
  }
}

@media (hover: hover) {
  robla-scene-menu .tray button:enabled:hover,
  robla-scene-menu .settings button:enabled:not([aria-pressed='true']):hover {
    background-color: #ffffff30;
  }

  robla-scene-menu .tray [data-action='primary']:enabled:hover {
    background-color: white;
  }

  robla-scene-menu[variant='fan'] .tray button:enabled:not([data-action='primary'], .aim, :active):hover {
    background-color: #393635;
  }
}

robla-scene-menu .tray button.aim:enabled,
robla-scene-menu .tray button:enabled:active {
  color: var(--ink);
  background: var(--paper);
  box-shadow: 0 0 0 2px var(--ink), 0 0 0 4px var(--paper);
}

@media (prefers-reduced-motion: no-preference) {
  robla-scene-menu[data-open='true']:not([variant='fan']) .tools,
  robla-scene-menu[variant='fan'][data-open='true'] .tools button,
  robla-scene-menu .settings:not([hidden]) {
    animation: robla-menu-arrive var(--ease) both;
  }

  @keyframes robla-menu-arrive {
    from {
      opacity: 0;
      transform: var(--enter, none);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }
}

@container (width < 287px) or (height < 287px) {
  robla-scene-menu[variant='fan'] .tools {
    --reach: max(112px, calc(31px * var(--steps)));

    & button {
      width: 44px;
      height: 44px;
    }
  }
}

/* Make room for the same controls in miniature embedded players. */
@container (width < 250px) or (height < 250px) {
  robla-scene-menu[variant='fan'] .tools {
    display: flex;
    flex-wrap: wrap-reverse;
    justify-content: flex-end;
    width: min(205px, calc(100cqw - 12px));
    height: auto;
    bottom: 54px;

    & button {
      position: relative;
      width: 44px;
      height: 44px;
      translate: none;
    }
  }
}

@container (height < 182px) {
  robla-scene-menu .tray button {
    width: 44px;
    height: 44px;
  }

  robla-scene-menu:not([variant='side'], [variant='fan']) .tools {
    padding: 1px;
    gap: 1px;
    bottom: calc(100% + 2px);
  }
}
`;
