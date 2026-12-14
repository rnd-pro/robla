import { CLAW_WRIST } from '../hose.js';
import { SCOUT_DEFAULT_FACE, SCOUT_FACE_ORDER, SCOUT_FACES, SCOUT_GREEN } from './scout-faces.js';

// The Scout Robla Robot: the round robot made compact and quick. An ink-black shell with a white glass ring round its
// waist, two ducted fans that spin with its speed, an antenna with a green LED that lights up while it speaks, an
// LED-matrix screen for a face, and thin telescopic hoses with three-prong grabbers. It is the fastest of the robots:
// a tight quick bob, hard leans into every move, an overshoot it corrects.

const SHELL = '#141619';
const OUTLINE = '#050607';
const GLASS = 'rgba(255,255,255,.62)';
// The art is drawn in body units (the 30 px radius of the reference body) on a 90 x 90 field round the centre.
const FIELD = 45;
const FANS = [
  {
    x: -27,
    y: -16,
  },
  {
    x: 27,
    y: -16,
  },
];
// The screen on the shell, in body units from the centre.
const SCREEN = {
  x: -22,
  y: -20,
  width: 44,
  height: 30,
};

const fanMarkup = ({ x, y }) => `<circle cx="${x}" cy="${y}" r="11" fill="${SHELL}" stroke="${OUTLINE}" stroke-width="1.6"/>
    <circle cx="${x}" cy="${y}" r="8.2" fill="#08090a"/>
    <g data-scout-fan transform="translate(${x} ${y})" fill="${SCOUT_GREEN}">
      ${[0, 120, 240].map((turn) => `<path transform="rotate(${turn})" d="M0 0 C1.6 -2.4 6.4 -3.4 7.2 -1 C6.6 1.2 2.4 1.4 0 0 Z"/>`).join('')}
      <circle r="1.9" fill="#08090a" stroke="${SCOUT_GREEN}" stroke-width=".9"/>
    </g>`;

// Behind the screen: the fans, the antenna, the back of the ring and the shell.
const backMarkup = () => `
    ${FANS.map(fanMarkup).join('')}
    <path d="M0 -26 V-34" stroke="#2a2e33" stroke-width="2.4" stroke-linecap="round"/>
    <rect x="-4" y="-29.5" width="8" height="3.6" rx="1.5" fill="#1d2023" stroke="${OUTLINE}" stroke-width=".8"/>
    <circle data-scout-led cx="0" cy="-38" r="4.5" fill="${SCOUT_GREEN}" opacity=".35" style="filter:blur(2px)"/>
    <circle cx="0" cy="-38" r="3.6" fill="${SCOUT_GREEN}" stroke="${OUTLINE}" stroke-width="1.2"/>
    <circle cx="-1.2" cy="-39.2" r="1" fill="#fff" fill-opacity=".7"/>
    <path d="M-36 9 A36 8 0 0 1 36 9" fill="none" stroke="${OUTLINE}" stroke-width="7.5" stroke-opacity=".8"/>
    <path d="M-36 9 A36 8 0 0 1 36 9" fill="none" stroke="${GLASS}" stroke-width="5.5"/>
    <circle r="28.3" fill="none" stroke="color-mix(in srgb, var(--robla-paper) 45%, transparent)" stroke-width="1"/>
    <circle r="27" fill="${SHELL}" stroke="${OUTLINE}" stroke-width="2"/>
    <path d="M-18 -16.5 A24 24 0 0 1 -4 -23.6" fill="none" stroke="#4a5058" stroke-width="2.4" stroke-linecap="round"/>
    <circle cx="16" cy="-19" r="1.4" fill="#fff" fill-opacity=".35"/>
    <rect x="${SCREEN.x - 1.2}" y="${SCREEN.y - 1.2}" width="${SCREEN.width + 2.4}" height="${SCREEN.height + 2.4}" rx="11"
      fill="#07090a" stroke="#2a2e33" stroke-width="1.2"/>`;

// In front of the screen: the front of the ring and the vent grille under it.
const frontMarkup = () => `
    <path d="M-36 9 A36 8 0 0 0 36 9" fill="none" stroke="${OUTLINE}" stroke-width="7.5" stroke-opacity=".8"/>
    <path d="M-36 9 A36 8 0 0 0 36 9" fill="none" stroke="${GLASS}" stroke-width="5.5"/>
    <path d="M-30 11.5 A34 6.5 0 0 0 -8 15.6" fill="none" stroke="#fff" stroke-opacity=".8" stroke-width="1.2" stroke-linecap="round"/>
    <g fill="${SCOUT_GREEN}" stroke="${OUTLINE}" stroke-width=".6">
      <path d="M-9.5 19.5 h4.6 l.4 5.4 h-3.8 Z"/><path d="M-2.3 19.5 h4.6 v6 h-4.6 Z"/><path d="M4.9 19.5 h4.6 l-1.2 5.4 h-3.8 Z"/>
    </g>`;

/**
 * @param {Document} doc
 * @param {number} radius
 * @param {string} markup
 */
function artLayer(doc, radius, markup) {
  let unit = radius / 30;
  let layer = doc.createElement('span');
  layer.style.cssText = `position:absolute;left:${(30 - FIELD) * unit}px;top:${(30 - FIELD) * unit}px;
    width:${FIELD * 2 * unit}px;height:${FIELD * 2 * unit}px;pointer-events:none`;
  layer.innerHTML = `<svg viewBox="${-FIELD} ${-FIELD} ${FIELD * 2} ${FIELD * 2}" width="100%" height="100%" aria-hidden="true"
    style="display:block;overflow:visible">${markup}</svg>`;
  return layer;
}

/**
 * @param {Document} doc
 * @param {{ avatarSrc: string, radius: number }} options
 * @returns {import('../rig-character.js').PresenterCharacterParts}
 */
function build(doc, { avatarSrc, radius }) {
  let unit = radius / 30;
  let px = (value) => `${value * unit}px`;
  // The screen's box inside the body box (whose corner is 30 body units up and left of the centre).
  let screenBox = `left:${px(30 + SCREEN.x)};top:${px(30 + SCREEN.y)};width:${px(SCREEN.width)};height:${px(SCREEN.height)}`;
  let body = doc.createElement('div');
  body.className = 'pc-rig-body';
  body.setAttribute('aria-hidden', 'true');
  body.style.cssText = `position:absolute;left:0;top:0;box-sizing:border-box;pointer-events:none;
    width:${px(60)};height:${px(60)};margin:${px(-30)} 0 0 ${px(-30)};border-radius:50%;opacity:0`;
  let back = artLayer(doc, radius, backMarkup());
  back.style.filter = 'drop-shadow(0 4px 7px rgba(0,0,0,.3))';
  body.appendChild(back);
  // The bare screen the lowered face plate hides: the photo, the waiting count and the play sign show on it.
  let photo = doc.createElement('span');
  photo.style.cssText = `position:absolute;${screenBox};border-radius:${px(10)};pointer-events:none;
    background:#050807 ${avatarSrc ? `url("${avatarSrc}")` : ''} 50% 50% / cover no-repeat;transition:opacity .2s;
    display:grid;place-items:center;color:${SCOUT_GREEN};font:700 ${radius * 0.42}px/1 ui-monospace, Menlo, monospace;
    font-variant-numeric:tabular-nums;text-shadow:0 0 3px ${SCOUT_GREEN}`;
  // While the lesson waits: a row of LED dots under the time waited.
  let faceTicks = doc.createElement('span');
  faceTicks.style.cssText = `position:absolute;left:${px(8)};right:${px(8)};bottom:${px(4)};height:${px(2.4)};display:none;
    background:repeating-linear-gradient(90deg, ${SCOUT_GREEN} 0 ${px(2.4)}, transparent ${px(2.4)} ${px(5.6)})`;
  let faceText = doc.createElement('span');
  faceText.style.cssText = 'position:relative';
  let facePlay = doc.createElement('span');
  facePlay.style.cssText = 'position:absolute;inset:0;display:none;place-items:center;pointer-events:none';
  // A play sign of LED pixels.
  facePlay.innerHTML = `<svg viewBox="0 0 12 12" width="${Math.round(radius * 0.6)}" height="${Math.round(radius * 0.6)}" aria-hidden="true"
    style="filter:drop-shadow(0 0 1.5px ${SCOUT_GREEN})"><path fill="${SCOUT_GREEN}"
    d="M2 1h2v10H2Z M4 2h2v8H4Z M6 3h2v6H6Z M8 4h2v4H8Z M10 5h1v2h-1Z"/></svg>`;
  photo.append(faceTicks, faceText, facePlay);
  body.appendChild(photo);
  // Word beads: green pixels running round the screen on the shell, under the face plate and the ring.
  let orbit = doc.createElement('span');
  orbit.style.cssText = `position:absolute;left:${px(30 - 27)};top:${px(30 + SCREEN.y + SCREEN.height / 2 - 27)};
    width:${px(54)};height:${px(54)};pointer-events:none;opacity:0;transition:opacity .2s`;
  body.appendChild(orbit);
  let visor = doc.createElement('span');
  visor.setAttribute('data-rig-mask', 'up');
  visor.style.cssText = `position:absolute;${screenBox};border-radius:${px(10)};overflow:hidden;pointer-events:none`;
  body.appendChild(visor);
  let mouth = doc.createElement('span');
  mouth.style.cssText = `position:absolute;left:50%;top:${px(30 + SCREEN.y + SCREEN.height / 2 + 8)};box-sizing:border-box;
    border-radius:${px(1.5)};transform:translate(-50%,-50%);opacity:0;background:#0a1a0f;border:1.5px solid ${SCOUT_GREEN};
    box-shadow:0 0 ${px(4)} color-mix(in srgb, ${SCOUT_GREEN} 70%, transparent)`;
  // An LED mouth has no tongue; the rig still sets its opacity.
  let tongue = doc.createElement('span');
  tongue.style.cssText = 'display:none';
  mouth.appendChild(tongue);
  body.appendChild(mouth);
  body.appendChild(artLayer(doc, radius, frontMarkup()));
  // Sockets with a green ring at the ends of the glass ring, where the hoses leave.
  let ports = ['left', 'right'].map((side) => {
    let socket = doc.createElement('span');
    socket.style.cssText = `position:absolute;top:${px(30 + 12 - 4)};${side}:${px(-9)};width:${px(8)};height:${px(8)};
      box-sizing:border-box;border-radius:50%;background:${SHELL};border:${px(1.6)} solid ${SCOUT_GREEN};
      box-shadow:0 0 0 1px ${OUTLINE}`;
    body.appendChild(socket);
    return socket;
  });
  let own = {
    fans: [...back.querySelectorAll('[data-scout-fan]')],
    led: back.querySelector('[data-scout-led]'),
    spin: 0,
    glow: 0.35,
  };
  return {
    body,
    photo,
    faceTicks,
    faceText,
    facePlay,
    visor,
    orbit,
    mouth,
    tongue,
    ports,
    own,
  };
}

// The fans turn with the flight speed, capped below the rate at which three blades would seem to stand or run back.
const FAN_IDLE_DEG_S = 540;
const FAN_DEG_PER_PX = 2.4;
const FAN_MAX_DEG_S = 2200;

/**
 * @param {import('../rig-character.js').PresenterCharacterParts} parts
 * @param {import('../rig-character.js').PresenterLookFrame} now
 */
function frame({ own }, { dt, speed, talking, still }) {
  let glow = talking ? 1 : 0.35;
  own.glow = still ? glow : own.glow + (glow - own.glow) * (1 - Math.exp(-dt / 0.08));
  own.led.setAttribute('opacity', own.glow.toFixed(2));
  if (still) return;
  own.spin = (own.spin + Math.min(FAN_MAX_DEG_S, FAN_IDLE_DEG_S + speed * FAN_DEG_PER_PX) * dt) % 360;
  own.fans.forEach((fan, index) => {
    let {
      x,
      y,
    } = FANS[index];
    // The two fans turn against each other, as a pair of rotors does.
    fan.setAttribute('transform', `translate(${x} ${y}) rotate(${(index ? -own.spin : own.spin).toFixed(1)})`);
  });
}

const VISOR = Object.freeze({
  lowered: 'scale(1)',
  // Off: the screen collapses to a short line, as an LED panel powering down.
  lifted: 'scale(.55, .04)',
  lowering: 'transform .2s cubic-bezier(.2,1.5,.45,1)',
  lifting: 'transform .12s cubic-bezier(.6,0,.9,.4)',
});

/**
 * A face plate on the screen.
 *
 * @param {string} svg
 * @param {boolean} lowered
 */
const faceplate = (svg, lowered) => `<svg viewBox="0 0 44 30" width="100%" height="100%" aria-hidden="true"
      style="display:block;transform-origin:50% 50%;transform:${lowered ? VISOR.lowered : VISOR.lifted}">${svg}</svg>`;

/**
 * Three prongs round a green hub, drawn for the left arm with the tip at (0,0) and the hub at the wrist. `closure` 0 is
 * open, 1 closes the outer prongs on the middle one.
 *
 * @param {number} closure
 */
function grabberPaths(closure = 0) {
  let open = 1 - Math.max(0, Math.min(1, Number(closure) || 0));
  let length = Math.hypot(CLAW_WRIST.x, CLAW_WRIST.y);
  let ux = -CLAW_WRIST.x / length;
  let uy = -CLAW_WRIST.y / length;
  let at = (along, side) => `${(CLAW_WRIST.x + ux * along - uy * side).toFixed(2)} ${(CLAW_WRIST.y + uy * along + ux * side).toFixed(2)}`;
  let prong = (side) => `M${at(3, side * 2)} L${at(length * 0.5, side * (5 + 4 * open))} L${at(length * 0.9, side * (1.4 + 4.4 * open))} L${at(length * 1.04, side * (0.3 + 3 * open))}`;
  return [
    prong(1),
    `M${at(3, 0)} L${at(length * 0.97, 0)}`,
    prong(-1),
  ];
}

const GRABBER = Object.freeze({
  paths: grabberPaths,
  markup: `<path data-claw-finger stroke-width="2.6"/><path data-claw-finger stroke-width="2.2"/><path data-claw-finger stroke-width="2.6"/>
      <circle data-claw-hinge cx="${CLAW_WRIST.x}" cy="${CLAW_WRIST.y}" r="4.4" fill="${SHELL}" stroke="${SCOUT_GREEN}" stroke-width="1.6"/>`,
});

/** @type {import('../rig-character.js').PresenterMotionProfile} */
const MOTION = Object.freeze({
  reach: 180,
  holdReach: 100,
  reachTauS: 0.2,
  // Hard leans into every move, on a quick spring.
  roll: {
    limitDeg: 24,
    spring: {
      stiffness: 40,
      damping: 3.6,
    },
  },
  maxSpeed: 520,
  aimTauS: 0.18,
  lookTauS: 0.35,
  waitPull: 0.16,
  plannedWaitPull: 0.6,
  landedSpeedPxS: 260,
  retractTauS: 0.05,
  // Stiffer and less damped than the Robla Robot: it gets there first, overshoots and corrects.
  spring: {
    stiffness: 18,
    damping: 4.2,
  },
  drag: {
    spring: {
      stiffness: 80,
      damping: 13,
    },
    maxSpeed: 1800,
  },
  push: {
    grabDistPx: 30,
    accel: 2100,
    timeS: 0.28,
    releasePx: 140,
    throwTauS: 0.03,
    speedBoost: 1.6,
  },
  // A tight, quick bob: a small craft on its fans.
  hover: {
    bob: [
      {
        period: 420,
        amplitude: 2.2,
      },
      {
        period: 760,
        amplitude: 1.4,
      },
    ],
    drift: {
      period: 900,
      amplitude: 2,
    },
    wobble: {
      period: 640,
      amplitude: 2,
    },
  },
  // Quick blinks, often.
  eyes: {
    tauS: 0.06,
    blinkMs: 90,
    blinkGapMs: [
      1800,
      4200,
    ],
  },
  mouthTauS: 0.035,
});

/** @type {import('../rig-character.js').PresenterCharacter} */
export const SCOUT_ROBLA_ROBOT = Object.freeze({
  id: 'scout-robla-robot',
  // The shell is a 27 unit circle; the fans, the antenna's LED and the sockets reach 44 at any roll, the grille 32.
  geometry: {
    radius: 30,
    collision: 32,
    extent: {
      left: 44,
      right: 44,
      top: 44,
      bottom: 32,
    },
    eye: {
      x: 0,
      y: -9,
    },
    speech: {
      x: 0,
      y: -6,
    },
  },
  look: {
    build,
    faceplate,
    visor: VISOR,
    mouth: {
      width: 0.55,
      height: 0.32,
      // Lit while the screen is on, an outline on the bare screen.
      visor: {
        border: '#c8ffd8',
        fill: SCOUT_GREEN,
      },
      bare: {
        border: SCOUT_GREEN,
        fill: '#0a1a0f',
      },
    },
    bead: `border-radius:1px;opacity:0;background:${SCOUT_GREEN};box-shadow:0 0 3px ${SCOUT_GREEN}`,
    frame,
  },
  faces: {
    variants: SCOUT_FACES,
    order: SCOUT_FACE_ORDER,
    fallback: SCOUT_DEFAULT_FACE,
  },
  arms: {
    rigid: true,
    home: {
      x: 40,
      y: 44,
    },
    claw: GRABBER,
    hoseWidth: 5,
  },
  motion: MOTION,
});
