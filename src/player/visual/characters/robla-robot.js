import { DEFAULT_MASK, MASK_ORDER, MASK_VARIANTS } from '../rig-masks.js';

// The Robla Robot: a round body behind a translucent matte-white glass ring, a face plate that slides down over its
// face while it speaks, a cartoon mouth, and a telescopic claw hose leaving a connector on each side.

/**
 * @param {Document} doc
 * @param {{ avatarSrc: string, radius: number }} options
 * @returns {import('../rig-character.js').PresenterCharacterParts}
 */
function build(doc, { avatarSrc, radius }) {
  let body = doc.createElement('div');
  body.className = 'pc-rig-body';
  body.setAttribute('aria-hidden', 'true');
  body.style.cssText = `position:absolute;left:0;top:0;box-sizing:border-box;pointer-events:none;
    width:${radius * 2}px;height:${radius * 2}px;margin:${-radius}px 0 0 ${-radius}px;
    border-radius:50%;opacity:0;
    /* A translucent matte-white ring: the page shows through it (softly blurred), and the dark
       outline stays. The face is clipped to the padding box, so only the ring is glass. */
    border:3px solid color-mix(in srgb, var(--robla-paper) 66%, transparent);
    -webkit-backdrop-filter:blur(3px);backdrop-filter:blur(3px);
    box-shadow:0 0 0 2px var(--robla-ink), 0 6px 18px rgba(0,0,0,.28)`;
  // The photo is its own layer, so it can fade out under the face mask and let the page show through.
  let photo = doc.createElement('span');
  photo.style.cssText = `position:absolute;inset:0;border-radius:50%;pointer-events:none;
    background:#22251f ${avatarSrc ? `url("${avatarSrc}")` : ''} 50% 50% / 120% no-repeat;transition:opacity .25s;
    /* The waiting timer takes the place of the photo: this layer is what the lifted visor reveals. */
    display:grid;place-items:center;color:#fff;font:800 ${radius * 0.5}px/1 var(--sn-font, system-ui, sans-serif);
    font-variant-numeric:tabular-nums;letter-spacing:.02em;text-shadow:0 1px 2px rgba(0,0,0,.6)`;
  body.appendChild(photo);
  // The waiting dial on the face the lifted visor reveals: hour marks round the rim and the time waited in the middle.
  let faceTicks = doc.createElement('span');
  faceTicks.style.cssText = `position:absolute;inset:3px;border-radius:50%;pointer-events:none;display:none;opacity:.9;
    background:repeating-conic-gradient(from -1.4deg, #fff 0 2.8deg, transparent 2.8deg 30deg);
    -webkit-mask:radial-gradient(circle closest-side, transparent calc(100% - 5px), #000 calc(100% - 5px));
    mask:radial-gradient(circle closest-side, transparent calc(100% - 5px), #000 calc(100% - 5px))`;
  let faceText = doc.createElement('span');
  faceText.style.cssText = 'position:relative';
  let facePlay = doc.createElement('span');
  facePlay.style.cssText = 'position:absolute;inset:0;display:none;place-items:center;pointer-events:none';
  facePlay.innerHTML = `<svg viewBox="0 0 24 24" width="${Math.round(radius * 0.8)}" height="${Math.round(radius * 0.8)}" aria-hidden="true"
    style="filter:drop-shadow(0 1px 2px rgba(0,0,0,.6))"><path d="M8.5 5.6v12.8a1 1 0 0 0 1.5.86l10.2-6.4a1 1 0 0 0 0-1.72L10 4.74a1 1 0 0 0-1.5.86Z" fill="#fff"/></svg>`;
  photo.appendChild(faceTicks);
  photo.appendChild(faceText);
  photo.appendChild(facePlay);
  let visor = doc.createElement('span');
  visor.setAttribute('data-rig-mask', 'up');
  visor.style.cssText = `position:absolute;inset:0;border-radius:50%;overflow:hidden;pointer-events:none`;
  // Under the frosted face: beads circle round the visor and each spoken word sets one going,
  // its size following the word's length. They take the theme's ink (no colour of their own) and are
  // blurred by the mask's glass, so they read as soft shapes moving behind it.
  let orbit = doc.createElement('span');
  orbit.style.cssText = 'position:absolute;inset:0;border-radius:50%;overflow:hidden;pointer-events:none;opacity:0;transition:opacity .3s';
  body.appendChild(orbit);
  body.appendChild(visor);
  let mouth = doc.createElement('span');
  mouth.style.cssText = `position:absolute;left:50%;top:68%;box-sizing:border-box;border-radius:50%;
    transform:translate(-50%,-50%);opacity:0;overflow:hidden;
    background:#240a0c;border:1.5px solid var(--robla-paper);
    box-shadow:0 0 0 1px rgba(0,0,0,.35)`;
  let tongue = doc.createElement('span');
  tongue.style.cssText = `position:absolute;left:50%;bottom:-18%;width:70%;height:55%;border-radius:50%;
    transform:translateX(-50%);background:#c47a72`;
  mouth.appendChild(tongue);
  body.appendChild(mouth);
  // Connectors where the hoses leave the body, drawn like the hose ports on
  // the claws (the body sits above the hose layer and would hide those).
  let ports = ['left', 'right'].map((side) => {
    let connector = doc.createElement('span');
    connector.style.cssText = `position:absolute;top:50%;${side}:-8px;width:6px;height:14px;margin-top:-7px;
      box-sizing:border-box;border-radius:3px;background:var(--robla-ink);
      box-shadow:0 0 0 2px var(--robla-paper)`;
    body.appendChild(connector);
    return connector;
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
  };
}

const VISOR = Object.freeze({
  lowered: 'translateY(0)',
  lifted: 'translateY(-110%)',
  lowering: 'transform .38s cubic-bezier(.34,1.56,.64,1)',
  lifting: 'transform .26s cubic-bezier(.5,0,.75,0)',
});

/**
 * A face plate in the visor, frosted, slid up out of the clip while lifted.
 *
 * @param {string} svg
 * @param {boolean} lowered
 */
const faceplate = (svg, lowered) => `<svg viewBox="0 0 54 54" width="100%" height="100%" aria-hidden="true"
      style="display:block;-webkit-backdrop-filter:blur(3px);backdrop-filter:blur(3px);transform:${lowered ? VISOR.lowered : VISOR.lifted}">${svg}</svg>`;

/** @type {import('../rig-character.js').PresenterMotionProfile} */
const MOTION = Object.freeze({
  reach: 190,
  // While the claw holds a selection the arm shortens and the body comes close.
  holdReach: 105,
  reachTauS: 0.3,
  // A limited pendulum around the centre of the circle.
  roll: {
    limitDeg: 16,
    spring: {
      stiffness: 26,
      damping: 3.2,
    },
  },
  maxSpeed: 380,
  aimTauS: 0.28,
  // The body never chases the claw directly: it perches by a slow, smoothed copy of the claw position, so a claw that
  // jumps across the page pulls the body along a long, soft curve.
  lookTauS: 0.55,
  // The body waits while the claw is thrown and is reeled in once it lands; with a planned perch it already drifts
  // toward it while the claw flies.
  waitPull: 0.12,
  plannedWaitPull: 0.5,
  landedSpeedPxS: 220,
  retractTauS: 0.07,
  // Slightly underdamped: the body overshoots a little and settles back.
  spring: {
    stiffness: 11,
    damping: 4.6,
  },
  // While the user holds the robot it follows the pointer on a firmer spring.
  drag: {
    spring: {
      stiffness: 70,
      damping: 13,
    },
    maxSpeed: 1600,
  },
  // Push-off: the free arm grabs the canvas right next to the body, behind the direction of travel, and shoves the body
  // away from it.
  push: {
    grabDistPx: 34,
    accel: 1700,
    timeS: 0.34,
    releasePx: 150,
    throwTauS: 0.035,
    speedBoost: 1.5,
  },
  // A slow bob and drift keep the hovering body alive between gestures; the wobble rocks it a little.
  hover: {
    bob: [
      {
        period: 900,
        amplitude: 4,
      },
      {
        period: 1700,
        amplitude: 3,
      },
    ],
    drift: {
      period: 1250,
      amplitude: 3.5,
    },
    wobble: {
      period: 1100,
      amplitude: 3,
    },
  },
  eyes: {
    tauS: 0.09,
    blinkMs: 120,
    blinkGapMs: [
      2600,
      6200,
    ],
  },
  mouthTauS: 0.045,
});

/** @type {import('../rig-character.js').PresenterCharacter} */
export const ROBLA_ROBOT = Object.freeze({
  id: 'robla-robot',
  // A round body: it perches by its circle, and its connectors stick out into the edge margin.
  geometry: {
    radius: 30,
    collision: 30,
    extent: {
      left: 30,
      right: 30,
      top: 30,
      bottom: 30,
    },
    eye: {
      x: 0,
      y: 0,
    },
    speech: {
      x: 0,
      y: 0,
    },
  },
  look: {
    build,
    faceplate,
    visor: VISOR,
    mouth: {
      width: 0.72,
      height: 0.56,
      // On the mask the mouth is a lit slot, without the cartoon lips.
      visor: {
        border: '#e9e7e2',
        fill: '#0d0d10',
      },
      bare: {
        border: 'var(--robla-paper)',
        fill: '#240a0c',
      },
    },
  },
  faces: {
    variants: MASK_VARIANTS,
    order: MASK_ORDER,
    fallback: DEFAULT_MASK,
  },
  arms: {
    rigid: true,
    home: {
      x: 48,
      y: 50,
    },
  },
  motion: MOTION,
});
