// Face mask: while the show plays the presenter wears a faceplate; on pause it lifts. The eyes in the plate look toward
// the accent: the claw, or the area being marked.
const MASK_OFF_DELAY_MS = 260;
const FIRST_BLINK_MS = 1800;

/**
 * The presenter's face: the visor with its face plates, the eyes and their blink, and the face the lifted visor
 * reveals (the play sign on pause, the waiting dial while the lesson waits).
 *
 * @param {{ parts: import('./rig-character.js').PresenterCharacterParts,
 *   character: import('./rig-character.js').PresenterCharacter, eyePoint: { x: number, y: number }, unit: number,
 *   media: { matches: boolean }, state: any, trace: (type: string, data: object) => void,
 *   focusZones: (time: number) => object[] }} rig `eyePoint` is where the eyes look from, beside the body's centre at body
 *   scale 1; `state` holds the rig's `docked`, `scale`, `pos`, `cursorPoint`, `active` and `speechNow`
 * @param {{ maskName?: string, onMaskChange?: Function | null, isPaused?: Function | null,
 *   isWaiting?: Function | null, onPlay?: Function | null }} options
 */
export function createRigFace({ parts, character, eyePoint, unit, media, state, trace, focusZones }, {
  maskName, onMaskChange = null, isPaused = null, isWaiting = null, onPlay = null,
}) {
  let { body, photo, faceTicks, faceText, facePlay, visor: mask, mouth } = parts;
  let { faces, look } = character;
  let { eyes } = character.motion;
  let waitingNow = () => typeof isWaiting === 'function' && Boolean(isWaiting());
  body.addEventListener('click', (event) => {
    if (body.dataset.face !== 'play' || typeof onPlay !== 'function') return;
    event.stopPropagation();
    onPlay();
  });
  let maskSvg = null;
  let eyeNodes = [];
  let maskKind = faces.variants[maskName] ? maskName : faces.fallback;
  let maskState = { on: false, offSince: 0 };
  let eyeState = { x: 0, y: 0, blinkAt: 0, blinkEnd: 0 };
  let timerState = { since: 0, text: '' };
  // (Re)draws the face mask; the lifted or lowered position is kept.
  let buildMask = () => {
    mask.innerHTML = look.faceplate(faces.variants[maskKind].svg, maskState.on);
    maskSvg = mask.firstElementChild;
    eyeNodes = [...mask.querySelectorAll('[data-eye]')];
  };
  buildMask();
  let setMask = (name) => {
    if (!faces.variants[name] || name === maskKind) return maskKind;
    maskKind = name;
    buildMask();
    trace('mask', { kind: name });
    if (typeof onMaskChange === 'function') onMaskChange(name);
    return maskKind;
  };
  // A double click on the presenter tries the next face.
  body.addEventListener('dblclick', (event) => {
    event.stopPropagation();
    setMask(faces.order[(faces.order.indexOf(maskKind) + 1) % faces.order.length]);
    // Show the mask even if the show is paused, so the new face can be judged.
    maskState.on = true;
    maskState.offSince = 0;
    maskSvg.style.transform = look.visor.lowered;
  });

  // Mask on while the narration plays, off after a short pause in playing (so the
  // gap between two scenes does not make it flicker); the eyes follow the accent.
  let update = (time, dt, talking) => {
    let { speechNow, docked, scale, pos, cursorPoint, active } = state;
    let playing = speechNow ? Boolean(speechNow.playing) : talking;
    let wantOn = playing && !docked && scale > 0.5;
    if (wantOn) {
      maskState.offSince = 0;
      maskState.on = true;
    } else if (maskState.on) {
      if (!maskState.offSince) maskState.offSince = time;
      if (time - maskState.offSince >= MASK_OFF_DELAY_MS) maskState.on = false;
    }
    let position = maskState.on ? 'down' : 'up';
    if (mask.getAttribute('data-rig-mask') !== position) {
      let down = position === 'down';
      mask.setAttribute('data-rig-mask', position);
      // Under the lowered mask the photo fades out, so the page shows through its translucent face.
      photo.style.transitionDelay = down ? '.12s' : '0s';
      photo.style.opacity = down ? '0' : '1';
      maskSvg.style.transition = media.matches ? 'none' : down ? look.visor.lowering : look.visor.lifting;
      maskSvg.style.transform = down ? look.visor.lowered : look.visor.lifted;
      let colours = down ? look.mouth.visor : look.mouth.bare;
      mouth.style.borderColor = colours.border;
      mouth.style.background = colours.fill;
    }
    if (!maskState.on || media.matches) return;
    // Look at the accent: the claw at work, else the middle of what is marked.
    let from = {
      x: pos.x + eyePoint.x * scale,
      y: pos.y + eyePoint.y * scale,
    };
    let at = cursorPoint && active !== null ? cursorPoint : null;
    if (!at) {
      let zone = focusZones(time)[0];
      if (zone) at = { x: (zone.left + zone.right) / 2, y: (zone.top + zone.bottom) / 2 };
    }
    let goalX = 0;
    let goalY = 0;
    if (at) {
      let dx = at.x - from.x;
      let dy = at.y - from.y;
      let dist = Math.hypot(dx, dy) || 1;
      let reach = Math.min(1, dist / 140);
      let travel = faces.variants[maskKind].travel * unit;
      goalX = dx / dist * reach * travel;
      goalY = dy / dist * reach * travel * 0.7;
    }
    let follow = 1 - Math.exp(-dt / eyes.tauS);
    eyeState.x += (goalX - eyeState.x) * follow;
    eyeState.y += (goalY - eyeState.y) * follow;
    if (!eyeState.blinkAt) eyeState.blinkAt = time + FIRST_BLINK_MS;
    if (time >= eyeState.blinkAt) {
      eyeState.blinkEnd = time + eyes.blinkMs;
      eyeState.blinkAt = time + eyes.blinkGapMs[0] + Math.random() * (eyes.blinkGapMs[1] - eyes.blinkGapMs[0]);
    }
    let squint = time < eyeState.blinkEnd ? 0.12 : 1;
    for (let eye of eyeNodes) eye.style.transform = `translate(${eyeState.x}px, ${eyeState.y}px) scaleY(${squint})`;
  };

  // On pause the face layer shows a play sign. While the lesson waits for the learner it is a dial: hour marks and the
  // time waited (m:ss), counted from the moment the visor starts to lift, so the dial is there when the face is
  // revealed. The lift itself is the faceplate's own; while the visor is down the face is hidden and the count starts
  // over.
  let updateTimer = (time) => {
    let { docked, scale } = state;
    let paused = typeof isPaused === 'function' && Boolean(isPaused());
    let showPlay = paused && !maskState.on && scale > 0.5;
    let face = showPlay ? 'play' : '';
    if ((body.dataset.face || '') !== face) {
      body.dataset.face = face;
      facePlay.style.display = showPlay ? 'grid' : 'none';
      body.style.cursor = showPlay && typeof onPlay === 'function' ? 'pointer' : '';
    }
    let waiting = !paused && waitingNow() && !maskState.on && !docked && scale > 0.5;
    if (waiting && !timerState.since) timerState.since = time;
    if (!waiting) timerState.since = 0;
    let text = '';
    if (waiting) {
      let seconds = Math.max(0, Math.floor((time - timerState.since) / 1000));
      text = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    }
    if (text !== timerState.text) {
      timerState.text = text;
      faceText.textContent = text;
      faceTicks.style.display = waiting ? 'block' : 'none';
    }
  };

  return {
    update,
    updateTimer,
    setMask,
    getMask: () => maskKind,
    visorDown: () => maskState.on,
  };
}
