import { artLayer, bodyUnits, CLAW_AXIS_DEG, CLAW_LENGTH, clawClosure, clawPoint, createCharacterBody } from './character-art.js';
import {
  ORIGAMI_DEFAULT_FACE, ORIGAMI_EYE_Y, ORIGAMI_EYES, ORIGAMI_FACE_ORDER, ORIGAMI_FACES, ORIGAMI_INK, ORIGAMI_PAPER, ORIGAMI_RED,
} from './origami-faces.js';

// The Origami Crane: a folded paper crane in off-white facets with red wing tips, a face on its head that a paper flap
// folds down over while it speaks, a beak that opens to talk, and for arms two threads from the wing tips that end in
// paper clips. It glides: a soft spring that carries it past its perch and back, hard banks into turns, and wing beats
// in bursts (always while it travels, now and then while it hovers).

const SHADE = '#ece5d8';
const DEEP = '#ddd4c4';
const BEAK = '#f08a5b';
const THREAD = '#3a312b';
const LINE = `stroke="${ORIGAMI_INK}" stroke-width="1.3" stroke-linejoin="round"`;
// The left wing about its shoulder, in body units (the right one is its mirror image).
const SHOULDER = {
  x: -12,
  y: -4,
};
const WING = {
  root: [-12, -8],
  tip: [-40, -12],
  fold: [-25, 0],
  trail: [-22, 10],
  base: [-12, 6],
};
// Where the thread leaves the wing, near the tip.
const THREAD_ROOT = {
  x: -36,
  y: -10,
};
// The face (flap, bare face) and the beak.
const FACE = {
  x: -9,
  y: -19,
  width: 18,
  height: 15,
};
const MOUTH_TOP = -7.6;
const GLIDE_DEG = 6;
const FLAP_DEG = 24;

const points = (...list) => list.map(([x, y]) => `${x},${y}`).join(' ');
const toward = ([x, y], [toX, toY], share) => [+(x + (toX - x) * share).toFixed(2), +(y + (toY - y) * share).toFixed(2)];

const wingMarkup = () => {
  let { root, tip, fold, trail, base } = WING;
  return `<g data-crane-wing transform="rotate(${GLIDE_DEG} ${SHOULDER.x} ${SHOULDER.y})">
      <polygon points="${points(root, fold, trail, base)}" fill="${SHADE}"/>
      <polygon points="${points(root, tip, fold)}" fill="${ORIGAMI_PAPER}"/>
      <polygon points="${points(fold, tip, trail)}" fill="${DEEP}"/>
      <polygon points="${points(tip, toward(tip, root, 0.24), toward(tip, trail, 0.24))}" fill="${ORIGAMI_RED}"/>
      <path d="M${fold} L${tip} M${root} L${fold} L${trail}" fill="none" stroke="${ORIGAMI_INK}" stroke-width=".8" stroke-opacity=".7"/>
      <polygon points="${points(root, tip, trail, base)}" fill="none" ${LINE}/>
    </g>`;
};

const artMarkup = () => `
    ${wingMarkup()}
    <g transform="scale(-1 1)">${wingMarkup()}</g>
    <polygon points="-9,15 0,17 0,40" fill="${ORIGAMI_PAPER}" ${LINE}/>
    <polygon points="0,17 9,15 0,40" fill="${DEEP}" ${LINE}/>
    <polygon points="-16,-6 -9,-4 0,2 0,21 -12,13" fill="${ORIGAMI_PAPER}" ${LINE}/>
    <polygon points="0,2 9,-4 16,-6 12,13 0,21" fill="${SHADE}" ${LINE}/>
    <polygon points="0,-41 -6,-22 0,-20" fill="${ORIGAMI_PAPER}" ${LINE}/>
    <polygon points="0,-41 0,-20 6,-22" fill="${SHADE}" ${LINE}/>
    <polygon points="-15,-18 -6,-27 6,-27 15,-18 10,-20 -10,-20" fill="${ORIGAMI_PAPER}" ${LINE}/>
    <path d="M-6 -27 L-10 -20 M6 -27 L10 -20" stroke="${ORIGAMI_INK}" stroke-width=".8" stroke-opacity=".7"/>
    <polygon points="-10,-20 10,-20 9,-4 0,2 -9,-4" fill="${ORIGAMI_PAPER}" ${LINE}/>`;

// The upper beak stays over the face, the flap and the opening lower beak.
const beakMarkup = () => `<polygon points="-3.2,-9.4 3.2,-9.4 0,-5.2" fill="${BEAK}" stroke="${ORIGAMI_INK}" stroke-width=".7" stroke-linejoin="round"/>`;

/** The bare face the folded-up flap shows: plain dot eyes, unless a photo takes the face. */
const restingFace = () => `<svg viewBox="0 0 ${FACE.width} ${FACE.height}" width="100%" height="100%" aria-hidden="true" style="display:block">
      ${ORIGAMI_EYES.map(({ x }) => `<circle cx="${x}" cy="${ORIGAMI_EYE_Y}" r="1.6" fill="${ORIGAMI_INK}"/>`).join('')}</svg>`;

/**
 * Where a thread leaves the wing at a wing angle, in body units about the centre: the left wing's point, mirrored for
 * the right one.
 *
 * @param {number} angleDeg
 */
function threadRoot(angleDeg) {
  let turn = angleDeg * Math.PI / 180;
  let dx = THREAD_ROOT.x - SHOULDER.x;
  let dy = THREAD_ROOT.y - SHOULDER.y;
  return {
    x: SHOULDER.x + dx * Math.cos(turn) - dy * Math.sin(turn),
    y: SHOULDER.y + dx * Math.sin(turn) + dy * Math.cos(turn),
  };
}

/**
 * Puts each port where its thread leaves the wing: the left arm leaves its port's left edge, the right arm the right.
 *
 * @param {HTMLElement[]} ports
 * @param {number} angleDeg
 * @param {(value: number) => string} px
 */
function placePorts(ports, angleDeg, px) {
  let { x, y } = threadRoot(angleDeg);
  ports[0].style.left = px(30 + x);
  ports[1].style.left = px(30 - x - 4);
  for (let port of ports) port.style.top = px(30 + y - 2);
}

/**
 * @param {Document} doc
 * @param {{ avatarSrc: string, radius: number }} options
 * @returns {import('../rig-character.js').PresenterCharacterParts}
 */
function build(doc, { avatarSrc, radius }) {
  let {
    px,
    box,
  } = bodyUnits(radius);
  let body = createCharacterBody(doc, radius);
  let art = artLayer(doc, radius, artMarkup());
  art.style.filter = 'drop-shadow(0 3px 4px rgba(43,36,32,.2))';
  body.appendChild(art);
  let photo = doc.createElement('span');
  photo.style.cssText = `position:absolute;${box(FACE)};pointer-events:none;transition:opacity .2s;
    background:${ORIGAMI_PAPER} ${avatarSrc ? `url("${avatarSrc}")` : ''} 50% 50% / cover no-repeat`;
  if (!avatarSrc) photo.innerHTML = restingFace();
  // On the chest: the play sign on pause, the time waited over a dashed crease while the lesson waits.
  let chest = `position:absolute;left:${px(-4)};right:${px(-4)};top:${px(20)};height:${px(10)};place-items:center`;
  let faceTicks = doc.createElement('span');
  faceTicks.style.cssText = `position:absolute;left:${px(-2)};right:${px(-2)};top:${px(31)};display:none;
    border-top:${px(1)} dashed ${ORIGAMI_INK}`;
  let faceText = doc.createElement('span');
  faceText.style.cssText = `${chest};display:grid;color:${ORIGAMI_INK};font:700 ${radius * 0.28}px/1 var(--sn-font, system-ui, sans-serif);
    font-variant-numeric:tabular-nums`;
  let facePlay = doc.createElement('span');
  facePlay.style.cssText = `${chest};display:none;pointer-events:none`;
  facePlay.innerHTML = `<svg viewBox="0 0 12 12" width="${Math.round(radius * 0.32)}" height="${Math.round(radius * 0.32)}" aria-hidden="true">
    <path d="M3 1.6 V10.4 L10.6 6 Z" fill="${ORIGAMI_RED}" stroke="${ORIGAMI_INK}" stroke-width="1" stroke-linejoin="round"/></svg>`;
  photo.append(faceTicks, faceText, facePlay);
  body.appendChild(photo);
  // Word beads: paper squares with a red edge circling the head, under the flap.
  let orbit = doc.createElement('span');
  orbit.style.cssText = `position:absolute;${box({
    x: -27,
    y: -12 - 27,
    width: 54,
    height: 54,
  })};pointer-events:none;opacity:0;transition:opacity .2s`;
  body.appendChild(orbit);
  let visor = doc.createElement('span');
  visor.setAttribute('data-rig-mask', 'up');
  visor.style.cssText = `position:absolute;${box(FACE)};overflow:hidden;pointer-events:none`;
  body.appendChild(visor);
  // The lower beak: it opens under the upper one, a dark gap over the orange mandible.
  let mouth = doc.createElement('span');
  mouth.style.cssText = `position:absolute;left:50%;top:${px(30 + MOUTH_TOP)};box-sizing:border-box;border:0;
    transform:translateX(-50%);opacity:0;background:#6b2418;clip-path:polygon(0 0, 100% 0, 50% 100%)`;
  let tongue = doc.createElement('span');
  tongue.style.cssText = 'display:none';
  let mandible = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  mandible.setAttribute('viewBox', '0 0 10 10');
  mandible.setAttribute('preserveAspectRatio', 'none');
  mandible.setAttribute('aria-hidden', 'true');
  mandible.setAttribute('style', 'position:absolute;inset:0;width:100%;height:100%');
  mandible.innerHTML = `<polygon points="1.2,3 8.8,3 5,10" fill="${BEAK}"/>`;
  mouth.append(tongue, mandible);
  body.appendChild(mouth);
  body.appendChild(artLayer(doc, radius, beakMarkup()));
  let ports = [0, 1].map(() => {
    let port = doc.createElement('span');
    port.style.cssText = `position:absolute;width:${px(4)};height:${px(4)};pointer-events:none`;
    body.appendChild(port);
    return port;
  });
  placePorts(ports, GLIDE_DEG, px);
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
      wings: [...art.querySelectorAll('[data-crane-wing]')],
      px,
      phase: 0,
      beat: 0,
      clock: 0,
      angle: GLIDE_DEG,
    },
  };
}

// Wing beats: always while it travels faster than this, and in a short burst every few seconds while it hovers.
const BEAT_SPEED_PX_S = 60;
const BURST_EVERY_S = 3.4;
const BURST_S = 0.9;
const BEAT_HZ = 3.2;
const BEAT_HZ_PER_PX = 1 / 250;
const BEAT_MAX_HZ = 5.6;

/**
 * @param {import('../rig-character.js').PresenterCharacterParts} parts
 * @param {import('../rig-character.js').PresenterLookFrame} now
 */
function frame({ own, ports }, { dt, speed, still }) {
  let angle = GLIDE_DEG;
  if (!still) {
    own.clock += dt;
    let beating = speed > BEAT_SPEED_PX_S || own.clock % BURST_EVERY_S < BURST_S;
    own.beat += ((beating ? 1 : 0) - own.beat) * (1 - Math.exp(-dt / 0.18));
    own.phase = (own.phase + Math.min(BEAT_MAX_HZ, BEAT_HZ + speed * BEAT_HZ_PER_PX) * dt * Math.PI * 2) % (Math.PI * 2);
    angle = GLIDE_DEG + own.beat * FLAP_DEG * Math.sin(own.phase);
  }
  if (angle === own.angle) return;
  own.angle = angle;
  let turn = `rotate(${angle.toFixed(2)} ${SHOULDER.x} ${SHOULDER.y})`;
  for (let wing of own.wings) wing.setAttribute('transform', turn);
  placePorts(ports, angle, own.px);
}

const VISOR = Object.freeze({
  lowered: 'perspective(60px) rotateX(0deg)',
  // Off: the flap folds back up over the head.
  lifted: 'perspective(60px) rotateX(-88deg)',
  lowering: 'transform .32s cubic-bezier(.3,1.35,.55,1)',
  lifting: 'transform .2s cubic-bezier(.55,0,.85,.35)',
});

/**
 * A face plate: the flap, hinged on its top edge.
 *
 * @param {string} svg
 * @param {boolean} lowered
 */
const faceplate = (svg, lowered) => `<svg viewBox="0 0 ${FACE.width} ${FACE.height}" width="100%" height="100%" aria-hidden="true"
      style="display:block;transform-origin:50% 0;transform:${lowered ? VISOR.lowered : VISOR.lifted}">${svg}</svg>`;

/**
 * A paper clip on a paper tab, drawn for the left arm with its far end at the tip: the outer wire loops round the tip,
 * the inner wire springs out across it when open and lies inside it when closed.
 *
 * @param {number} closure
 */
function clipPaths(closure = 0) {
  let open = 1 - clawClosure(closure);
  let end = CLAW_LENGTH;
  let at = clawPoint;
  return [
    `M${at(4, -3.2)} L${at(end - 3, -3.2)} C${at(end + 1.2, -3.2)} ${at(end + 1.2, 3.2)} ${at(end - 3, 3.2)} L${at(6.5, 3.2)}`,
    `M${at(6.5, 3.2)} C${at(3.4, 3.2)} ${at(3.4, -0.8)} ${at(6.5, -0.8)} L${at(end * 0.78, -0.8 + 6 * open)}`,
  ];
}

const CLIP = Object.freeze({
  paths: clipPaths,
  markup: `<path data-claw-finger stroke="#808a94" stroke-width="1.3"/><path data-claw-finger stroke="#808a94" stroke-width="1.3"/>
      <rect transform="translate(7.4 19.8) rotate(${CLAW_AXIS_DEG.toFixed(1)})" x="-3.5" y="-3.2" width="6.5" height="6.4" rx="1.2"
        fill="${ORIGAMI_PAPER}" stroke="${ORIGAMI_INK}" stroke-width="1"/>`,
});

/** @type {import('../rig-character.js').PresenterMotionProfile} */
const MOTION = Object.freeze({
  reach: 190,
  holdReach: 105,
  reachTauS: 0.25,
  // Hard banks into every turn, rocking out of them.
  roll: {
    limitDeg: 26,
    spring: {
      stiffness: 22,
      damping: 2.6,
    },
  },
  maxSpeed: 460,
  aimTauS: 0.22,
  lookTauS: 0.45,
  waitPull: 0.14,
  plannedWaitPull: 0.55,
  landedSpeedPxS: 240,
  retractTauS: 0.06,
  // A glider's spring: soft and lightly damped, it sails past its perch and comes back.
  spring: {
    stiffness: 9,
    damping: 3,
  },
  drag: {
    spring: {
      stiffness: 60,
      damping: 11,
    },
    maxSpeed: 1700,
  },
  push: {
    grabDistPx: 34,
    accel: 1900,
    timeS: 0.3,
    releasePx: 150,
    throwTauS: 0.035,
    speedBoost: 1.5,
  },
  // Light: a quick small bob, a wide drift and a rocking bank.
  hover: {
    bob: [
      {
        period: 700,
        amplitude: 2.6,
      },
      {
        period: 1300,
        amplitude: 1.6,
      },
    ],
    drift: {
      period: 1600,
      amplitude: 4.5,
    },
    wobble: {
      period: 1200,
      amplitude: 4,
    },
  },
  eyes: {
    tauS: 0.07,
    blinkMs: 110,
    blinkGapMs: [
      2200,
      5200,
    ],
  },
  mouthTauS: 0.04,
});

/** @type {import('../rig-character.js').PresenterCharacter} */
export const ORIGAMI_CRANE = Object.freeze({
  id: 'origami-crane',
  // Every point of the paper, at any wing angle, lies within 42 units of the centre (wing tips, the neck's point, the
  // tail's point), so the drawing stays in the extent at any roll.
  geometry: {
    radius: 30,
    collision: 36,
    extent: {
      left: 44,
      right: 44,
      top: 44,
      bottom: 44,
    },
    eye: {
      x: 0,
      y: -13,
    },
    speech: {
      x: 0,
      y: -24,
    },
  },
  look: {
    build,
    faceplate,
    visor: VISOR,
    mouth: {
      width: 0.3,
      height: 0.3,
      visor: {
        border: ORIGAMI_INK,
        fill: '#6b2418',
      },
      bare: {
        border: ORIGAMI_INK,
        fill: '#6b2418',
      },
    },
    bead: `border-radius:1px;opacity:0;background:${ORIGAMI_PAPER};box-shadow:0 0 0 1px ${ORIGAMI_RED}`,
    frame,
  },
  faces: {
    variants: ORIGAMI_FACES,
    order: ORIGAMI_FACE_ORDER,
    fallback: ORIGAMI_DEFAULT_FACE,
  },
  arms: {
    rigid: false,
    home: {
      x: 7,
      y: 32,
    },
    claw: CLIP,
    hoseWidth: 1.6,
    hoseDash: [
      1,
      0,
    ],
    hoseStyle: `--robla-ink:${THREAD};--robla-paper:${ORIGAMI_PAPER}`,
  },
  motion: MOTION,
});
