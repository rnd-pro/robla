import { artLayer, bodyUnits, CLAW_LENGTH, clawClosure, clawPoint, createCharacterBody } from './character-art.js';
import { LUMEN_DEFAULT_FACE, LUMEN_EYE, LUMEN_EYE_Y, LUMEN_EYES, LUMEN_FACE_ORDER, LUMEN_FACES, LUMEN_VIOLET } from './lumen-faces.js';

// The Lumen Jellyfish: a translucent cyan and lilac bell with a violet outline that stays readable on a white page, a
// frilled skirt and four short trailing frills, and two long tentacles for arms whose curled tips grip. It swims by
// pulses (the bell contracts and relaxes, faster when it travels) and drifts between them: slow to start and stop,
// a gentle sway, long soft curves. While it speaks a glow blooms inside the bell with its lit eyes.

const CYAN = '#8ff0f7';
const LILAC = '#cfa8f5';
const FRILL = '#dcc2fa';
// The bell, in body units: a dome from the crown down to a scalloped rim.
const CROWN = -34;
const HALF_WIDTH = 31;
const SCALLOPS = 5;
const PULSE_CENTRE_Y = -14;
// The face (plate, bare face) over the bell, and the mouth under the eyes.
const FACE = {
  x: -21,
  y: -27,
  width: 42,
  height: 24,
};
const MOUTH_Y = -7;
const FRILLS = [
  -12,
  -4,
  4,
  12,
];
const FRILL_TOP = 6;
const FRILL_TIP = 33;

const rim = () => Array.from({ length: SCALLOPS }, (_, index) => {
  let step = HALF_WIDTH * 2 / SCALLOPS;
  let from = HALF_WIDTH - step * index;
  return ` Q${(from - step / 2).toFixed(1)} 7 ${(from - step).toFixed(1)} 0`;
}).join('');
const BELL = `M${-HALF_WIDTH} 0 C-32.5 -21 -18 ${CROWN} 0 ${CROWN} C18 ${CROWN} 32.5 -21 ${HALF_WIDTH} 0${rim()} Z`;
// The lilac lower band with the cheeks, inside the bell.
const BAND = `M-31.2 -9 C-26 -14 -20 -11 -17 -7 C-12 -2 -6 -5 0 -5 C6 -5 12 -2 17 -7 C20 -11 26 -14 31.2 -9
  C31.3 -6 31.2 -3 ${HALF_WIDTH} 0${rim()} C-31.2 -3 -31.3 -6 -31.2 -9 Z`;
const SKIRT = 'M-20 0 Q-20 6 -15 7 Q-10 10 -5 7.5 Q0 10.5 5 7.5 Q10 10 15 7 Q20 6 20 0 Z';

/**
 * A frill hanging from the skirt, swaying by `wave` (-1..1) and lifted a little by the pulse.
 *
 * @param {number} x
 * @param {number} wave
 * @param {number} pulse
 */
const frillPath = (x, wave, pulse) => {
  let tip = FRILL_TIP - pulse * 2;
  return `M${x} ${FRILL_TOP} C${(x + 4 * wave).toFixed(2)} 13 ${(x - 4 * wave).toFixed(2)} 21 ${(x + 2.5 * wave).toFixed(2)} ${tip.toFixed(2)}`;
};
const restWave = (index) => (index % 2 ? -0.8 : 0.8);

const artMarkup = () => `
    <g stroke-linecap="round" fill="none">
      ${FRILLS.map((x, index) => `<g data-lumen-frill>
        <path d="${frillPath(x, restWave(index), 0)}" stroke="${LUMEN_VIOLET}" stroke-width="5.4"/>
        <path d="${frillPath(x, restWave(index), 0)}" stroke="${FRILL}" stroke-width="3"/></g>`).join('')}
    </g>
    <path d="${SKIRT}" fill="#d9b6f8" stroke="${LUMEN_VIOLET}" stroke-width="1.6" stroke-linejoin="round"/>
    <g data-lumen-bell>
      <path d="${BELL}" fill="${CYAN}" fill-opacity=".8"/>
      <path d="${BAND}" fill="${LILAC}" fill-opacity=".85"/>
      <ellipse cx="-15" cy="-24" rx="7" ry="3.6" transform="rotate(-38 -15 -24)" fill="#fff" fill-opacity=".6"/>
      <circle cx="-23" cy="-14" r="1.8" fill="#fff" fill-opacity=".6"/>
      <path d="M12 -30.5 C18 -29.5 22.5 -26.5 24.5 -22" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="2" stroke-linecap="round"/>
      <path d="${BELL}" fill="none" stroke="${LUMEN_VIOLET}" stroke-width="2.4" stroke-linejoin="round"/>
    </g>`;

/** The bare face the lifted glow shows: resting eyes and a smile, unless a photo takes the face. */
const restingFace = () => `<svg viewBox="0 0 ${FACE.width} ${FACE.height}" width="100%" height="100%" aria-hidden="true" style="display:block">
      ${LUMEN_EYES.map(({ x }) => `<circle cx="${x}" cy="${LUMEN_EYE_Y}" r="3.2" fill="${LUMEN_EYE}"/>`).join('')}
      <path d="M17 ${MOUTH_Y - FACE.y - 1} Q21 ${MOUTH_Y - FACE.y + 2.5} 25 ${MOUTH_Y - FACE.y - 1}" fill="none" stroke="${LUMEN_EYE}"
        stroke-width="1.4" stroke-linecap="round"/></svg>`;

/**
 * @param {Document} doc
 * @param {{ avatarSrc: string, radius: number }} options
 * @returns {import('../rig-character.js').PresenterCharacterParts}
 */
function build(doc, { avatarSrc, radius }) {
  let {
    unit,
    px,
    box,
  } = bodyUnits(radius);
  let body = createCharacterBody(doc, radius);
  let art = artLayer(doc, radius, artMarkup());
  art.style.filter = 'drop-shadow(0 3px 4px rgba(60,20,90,.22))';
  body.appendChild(art);
  let photo = doc.createElement('span');
  photo.style.cssText = `position:absolute;${box(FACE)};border-radius:45%;pointer-events:none;transition:opacity .25s;
    ${avatarSrc ? `background:url("${avatarSrc}") 50% 50% / cover no-repeat` : ''}`;
  if (!avatarSrc) photo.innerHTML = restingFace();
  // On the crown of the bell: the play sign on pause, the time waited under a dotted arc while the lesson waits.
  let crown = `position:absolute;left:0;right:0;top:${px(-6)};height:${px(10)};place-items:center`;
  let faceTicks = doc.createElement('span');
  faceTicks.style.cssText = `position:absolute;left:${px(5)};right:${px(5)};top:${px(-9)};height:${px(16)};display:none;
    border-top:${px(1.6)} dotted ${LUMEN_VIOLET};border-radius:50% 50% 0 0 / 100% 100% 0 0`;
  let faceText = doc.createElement('span');
  faceText.style.cssText = `${crown};display:grid;color:${LUMEN_VIOLET};font:800 ${radius * 0.3}px/1 var(--sn-font, system-ui, sans-serif);
    font-variant-numeric:tabular-nums;text-shadow:0 0 3px #fff`;
  let facePlay = doc.createElement('span');
  facePlay.style.cssText = `${crown};display:none;pointer-events:none`;
  facePlay.innerHTML = `<svg viewBox="0 0 12 12" width="${Math.round(radius * 0.42)}" height="${Math.round(radius * 0.42)}" aria-hidden="true">
    <path d="M3 1.6 V10.4 L10.6 6 Z" fill="${LUMEN_VIOLET}" stroke="#fff" stroke-width="1.2" stroke-linejoin="round"/></svg>`;
  photo.append(faceTicks, faceText, facePlay);
  body.appendChild(photo);
  // Word beads: bright sparks running round the inside of the bell, under the glow.
  let orbit = doc.createElement('span');
  orbit.style.cssText = `position:absolute;${box({
    x: -27,
    y: -15 - 27,
    width: 54,
    height: 54,
  })};pointer-events:none;opacity:0;transition:opacity .3s`;
  body.appendChild(orbit);
  let visor = doc.createElement('span');
  visor.setAttribute('data-rig-mask', 'up');
  visor.style.cssText = `position:absolute;${box(FACE)};border-radius:45%;overflow:hidden;pointer-events:none`;
  body.appendChild(visor);
  let mouth = doc.createElement('span');
  mouth.style.cssText = `position:absolute;left:50%;top:${px(30 + MOUTH_Y)};box-sizing:border-box;border-radius:50% 50% 46% 46%;
    transform:translate(-50%,-50%);opacity:0;overflow:hidden;background:#5a1a52;border:${px(1.4)} solid ${LUMEN_VIOLET}`;
  let tongue = doc.createElement('span');
  tongue.style.cssText = 'position:absolute;left:50%;bottom:-20%;width:70%;height:55%;border-radius:50%;transform:translateX(-50%);background:#ff8fb8';
  mouth.appendChild(tongue);
  body.appendChild(mouth);
  // The tentacles leave under the rim, inside the bell, so the translucent bell covers their roots.
  let ports = [-1, 1].map((sign) => {
    let port = doc.createElement('span');
    port.style.cssText = `position:absolute;${box({
      x: sign < 0 ? -26 : 20,
      y: -1,
      width: 6,
      height: 6,
    })};pointer-events:none`;
    body.appendChild(port);
    return port;
  });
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
    own: {
      bell: art.querySelector('[data-lumen-bell]'),
      frills: [...art.querySelectorAll('[data-lumen-frill]')].map((frill) => [...frill.children]),
      phase: 0,
      wave: 0,
      unit,
    },
  };
}

// A pulse: a quick contraction, then a slow relaxation. Calm, it beats about every 1.9 s; travelling, up to twice as
// often.
const PULSE_REST_HZ = 1 / 1.9;
const PULSE_HZ_PER_PX = 1 / 700;
const PULSE_MAX_HZ = 1.05;
const CONTRACT_SHARE = 0.28;

/** How contracted the bell is at `phase` (0..1 of a pulse): 0 relaxed, 1 fully contracted. */
const contraction = (phase) => (phase < CONTRACT_SHARE
  ? Math.sin(phase / CONTRACT_SHARE * Math.PI / 2)
  : Math.cos((phase - CONTRACT_SHARE) / (1 - CONTRACT_SHARE) * Math.PI / 2));

/**
 * @param {import('../rig-character.js').PresenterCharacterParts} parts
 * @param {import('../rig-character.js').PresenterLookFrame} now
 */
function frame({ own }, { dt, speed, still }) {
  let pulse = 0;
  if (!still) {
    own.phase = (own.phase + Math.min(PULSE_MAX_HZ, PULSE_REST_HZ + speed * PULSE_HZ_PER_PX) * dt) % 1;
    own.wave += dt * (2.2 + Math.min(4, speed / 120));
    pulse = contraction(own.phase);
  }
  own.bell.setAttribute('transform', `translate(0 ${PULSE_CENTRE_Y}) scale(${(1 - 0.07 * pulse).toFixed(3)} ${(1 + 0.05 * pulse).toFixed(3)}) translate(0 ${-PULSE_CENTRE_Y})`);
  own.frills.forEach((strokes, index) => {
    let wave = still ? restWave(index) : Math.sin(own.wave + index * 1.3) * (0.7 + Math.min(0.5, speed / 600));
    let d = frillPath(FRILLS[index], wave, pulse);
    strokes.forEach((stroke) => stroke.setAttribute('d', d));
  });
}

const VISOR = Object.freeze({
  lowered: 'scale(1)',
  // Off: the glow sinks back into the middle of the bell.
  lifted: 'scale(0)',
  lowering: 'transform .45s cubic-bezier(.3,1.4,.5,1)',
  lifting: 'transform .3s cubic-bezier(.5,0,.8,.4)',
});

/**
 * A face plate: the glow inside the bell.
 *
 * @param {string} svg
 * @param {boolean} lowered
 */
const faceplate = (svg, lowered) => `<svg viewBox="0 0 ${FACE.width} ${FACE.height}" width="100%" height="100%" aria-hidden="true"
      style="display:block;transform-origin:50% 50%;transform:${lowered ? VISOR.lowered : VISOR.lifted}">${svg}</svg>`;

// The curled tip of a tentacle, drawn for the left arm: from the wrist toward the tip, then curling back. Closed, the
// curl wraps tight round the tip. Points are [along, side] of the claw frame.
const CURL_OPEN = [
  [0, 0],
  [0.45, 1.5],
  [0.95, 3.5],
  [1, -1],
  [1.04, -6],
  [0.8, -8.5],
  [0.68, -5],
];
const CURL_CLOSED = [
  [0, 0],
  [0.45, 1],
  [0.98, 3.2],
  [1.02, 0],
  [1.08, -3.6],
  [0.86, -4.6],
  [0.84, -1.6],
];

/** @param {number} closure */
function curlPaths(closure = 0) {
  let shut = clawClosure(closure);
  let points = CURL_OPEN.map(([along, side], index) => clawPoint(
    (along + (CURL_CLOSED[index][0] - along) * shut) * CLAW_LENGTH,
    side + (CURL_CLOSED[index][1] - side) * shut,
  ));
  return [`M${points[0]} C${points[1]} ${points[2]} ${points[3]} C${points[4]} ${points[5]} ${points[6]}`];
}

const CURL = Object.freeze({
  paths: curlPaths,
  markup: '<path data-claw-finger stroke-width="4.4"/>',
});

/** @type {import('../rig-character.js').PresenterMotionProfile} */
const MOTION = Object.freeze({
  reach: 185,
  holdReach: 105,
  reachTauS: 0.4,
  // A gentle sway: it leans little and slowly.
  roll: {
    limitDeg: 10,
    spring: {
      stiffness: 14,
      damping: 4.5,
    },
  },
  maxSpeed: 300,
  aimTauS: 0.4,
  lookTauS: 0.8,
  waitPull: 0.1,
  plannedWaitPull: 0.4,
  landedSpeedPxS: 200,
  retractTauS: 0.11,
  // Soft and well damped: slow to start, slow to stop, a small overshoot it drifts back from.
  spring: {
    stiffness: 7,
    damping: 4.4,
  },
  drag: {
    spring: {
      stiffness: 55,
      damping: 12,
    },
    maxSpeed: 1300,
  },
  push: {
    grabDistPx: 30,
    accel: 1300,
    timeS: 0.45,
    releasePx: 140,
    throwTauS: 0.05,
    speedBoost: 1.35,
  },
  // A slow, deep float and a wide drift, as in water.
  hover: {
    bob: [
      {
        period: 1500,
        amplitude: 3.5,
      },
      {
        period: 2700,
        amplitude: 2.5,
      },
    ],
    drift: {
      period: 2300,
      amplitude: 3.5,
    },
    wobble: {
      period: 1900,
      amplitude: 2.5,
    },
  },
  // Slow, sleepy blinks.
  eyes: {
    tauS: 0.14,
    blinkMs: 160,
    blinkGapMs: [
      3000,
      7000,
    ],
  },
  mouthTauS: 0.06,
});

/** @type {import('../rig-character.js').PresenterCharacter} */
export const LUMEN_JELLYFISH = Object.freeze({
  id: 'lumen-jellyfish',
  // The bell is 31 units a side and 34 up; the frills hang to 33 below. With the sway, the pulse and the outline it
  // stays within the extent at any roll.
  geometry: {
    radius: 30,
    collision: 32,
    extent: {
      left: 38,
      right: 38,
      top: 40,
      bottom: 42,
    },
    eye: {
      x: 0,
      y: -15,
    },
    speech: {
      x: 0,
      y: -18,
    },
  },
  look: {
    build,
    faceplate,
    visor: VISOR,
    mouth: {
      width: 0.42,
      height: 0.34,
      // Rimmed with light while the glow is on.
      visor: {
        border: '#e8fdff',
        fill: LUMEN_EYE,
      },
      bare: {
        border: LUMEN_VIOLET,
        fill: '#5a1a52',
      },
    },
    bead: 'border-radius:50%;opacity:0;background:#f2feff;box-shadow:0 0 4px 1px #6eeaf5',
    frame,
  },
  faces: {
    variants: LUMEN_FACES,
    order: LUMEN_FACE_ORDER,
    fallback: LUMEN_DEFAULT_FACE,
  },
  arms: {
    rigid: false,
    home: {
      x: 0,
      y: 36,
    },
    claw: CURL,
    hoseWidth: 5.5,
    hoseDash: [
      1,
      0,
    ],
    hoseStyle: `--robla-ink:${FRILL};--robla-paper:${LUMEN_VIOLET}`,
  },
  motion: MOTION,
});
