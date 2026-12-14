const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

let overlapArea = (x, y, width, height, zone, margin) => {
  let w = Math.min(x + width / 2 + margin, zone.right) - Math.max(x - width / 2 - margin, zone.left);
  let h = Math.min(y + height / 2 + margin, zone.bottom) - Math.max(y - height / 2 - margin, zone.top);
  return w > 0 && h > 0 ? w * h : 0;
};

/**
 * The speech cloud: the subtitles as a comic balloon with thought-bubble puffs, floating above the presenter (below it
 * near the top edge), on the side away from the working claw, lagging behind with a springy bob, and never covering
 * what is marked nor the presenter's body.
 *
 * @param {{ doc: Document, overlay: HTMLElement, placement: import('./rig-character.js').PresenterPlacement,
 *   unit: number, media: { matches: boolean }, state: any, viewport: () => { width: number, height: number },
 *   bodySize: () => number, focusZones: (time: number) => object[] }} rig `state` holds the rig's `cursorPoint` and
 *   `scale`
 */
export function createRigCloud({ doc, overlay, placement, unit, media, state, viewport, bodySize, focusZones }) {
  // The cloud is placed round the point the speech leaves the body (its anchor) and keeps off the whole drawing.
  let {
    collision,
    extent,
    speech: speechPoint,
  } = placement;
  let up = extent.top + speechPoint.y;
  let down = extent.bottom - speechPoint.y;
  let aside = Math.max(extent.left + speechPoint.x, extent.right - speechPoint.x);
  let ink = 'var(--robla-ink)';
  // Theme-bound: the cloud's fill is the panel surface, its text the theme ink.
  let fill = 'var(--robla-paper)';
  let cloud = doc.createElement('div');
  cloud.className = 'pc-rig-cloud';
  cloud.setAttribute('aria-hidden', 'true');
  // Sizes follow the avatar (its radius) so the cloud stays in proportion.
  cloud.style.cssText = `position:absolute;left:0;top:0;box-sizing:border-box;pointer-events:none;opacity:0;
    width:max-content;max-width:${Math.round(176 * unit)}px;padding:${7 * unit}px ${15 * unit}px ${8 * unit}px;
    color:${ink};background:${fill};font:800 ${12 * unit}px/1.2 var(--sn-font, system-ui, sans-serif);
    text-align:center;text-transform:uppercase;letter-spacing:.03em;white-space:normal;overflow-wrap:normal;word-break:normal;hyphens:none;
    border:var(--robla-caption-border-width, 2px) solid var(--robla-caption-border, #000);border-radius:${22 * unit}px ${26 * unit}px ${24 * unit}px ${20 * unit}px / ${20 * unit}px ${22 * unit}px ${20 * unit}px ${24 * unit}px;
    box-shadow:0 ${6 * unit}px ${18 * unit}px rgba(0,0,0,.28);will-change:transform;`;
  let puffs = [9, 6.5, 4].map((size) => {
    let puff = doc.createElement('div');
    puff.className = 'pc-rig-puff';
    puff.style.cssText = `position:absolute;left:0;top:0;box-sizing:border-box;pointer-events:none;opacity:0;
      width:${size}px;height:${size}px;margin:${-size / 2}px 0 0 ${-size / 2}px;border-radius:50%;
      background:${fill};border:var(--robla-caption-border-width, 2px) solid var(--robla-caption-border, #000);will-change:transform;`;
    overlay.appendChild(puff);
    return puff;
  });
  overlay.appendChild(cloud);
  let cloudState = { x: 0, y: 0, scale: 0, ready: false, width: 0, height: 0, below: false };
  let spans = [];
  let first = 0;

  // A new phrase: one span per word, measured again before it is placed.
  let setPhrase = (texts, start, end) => {
    cloud.textContent = '';
    spans = [];
    for (let index = start; index <= end; index++) {
      let span = doc.createElement('span');
      span.textContent = texts[index];
      span.style.cssText = 'display:inline-block;white-space:nowrap;margin:0;transition:background-color .12s,color .12s;border-radius:.45em;padding:0 .16em';
      cloud.appendChild(span);
      spans.push(span);
      cloud.appendChild(doc.createTextNode(' '));
    }
    first = start;
    cloudState.width = 0;
    cloudState.measureAt = 2;
  };
  let markWord = (activeIndex) => {
    spans.forEach((span, offset) => {
      let current = first + offset === activeIndex;
      span.style.opacity = '1';
      span.style.background = current ? 'var(--robla-accent)' : 'transparent';
      span.style.color = current ? '#fff' : 'inherit';
    });
  };

  let place = (time, dt, shown, centre) => {
    let { cursorPoint, scale } = state;
    let anchor = {
      x: centre.x + speechPoint.x * scale,
      y: centre.y + speechPoint.y * scale,
    };
    let goalScale = shown ? 1 : 0;
    cloudState.scale = media.matches ? goalScale
      : cloudState.scale + (goalScale - cloudState.scale) * (1 - Math.exp(-dt / (shown ? 0.09 : 0.14)));
    if (Math.abs(goalScale - cloudState.scale) < 0.01) cloudState.scale = goalScale;
    if (cloudState.scale <= 0) {
      cloud.style.opacity = '0';
      puffs.forEach((puff) => { puff.style.opacity = '0'; });
      return;
    }
    const captionSize = bodySize();
    if (cloudState.captionSize !== captionSize) {
      cloudState.captionSize = captionSize;
      cloud.style.fontSize = `${12 * unit * captionSize}px`;
      cloud.style.maxWidth = `${176 * unit * captionSize}px`;
      cloud.style.padding = `${7 * unit * captionSize}px ${15 * unit * captionSize}px ${8 * unit * captionSize}px`;
      cloudState.measureAt = 1;
    }
    if (!cloudState.width || cloudState.measureAt > 0) {
      cloudState.width = cloud.offsetWidth || 140;
      cloudState.height = cloud.offsetHeight || 34;
      cloudState.measureAt = Math.max(0, (cloudState.measureAt || 0) - 1);
    }
    let view = viewport();
    let width = cloudState.width;
    let height = cloudState.height;
    let sideAway = cursorPoint ? (anchor.x >= cursorPoint.x ? 1 : -1) : 1;
    let wantBelow = cloudState.below
      ? anchor.y - up - height - 36 * unit < 8 + height
      : anchor.y - up - height - 36 * unit < 8;
    cloudState.below = wantBelow;
    let fitX = (x) => clamp(x, width / 2 + 8, view.width - width / 2 - 8);
    let fitY = (y) => clamp(y, height / 2 + 8, view.height - height / 2 - 8);
    let above = anchor.y - up - 22 * unit - height / 2;
    let below = anchor.y + down + 22 * unit + height / 2;
    let near = aside + 22 * unit + width / 2;
    let preferredY = wantBelow ? below : above;
    let otherY = wantBelow ? above : below;
    // The preferred spot first, then the other places round the body: the cloud
    // takes the first one that leaves the marked area uncovered.
    // A wide cloud near the screen edge is pushed back onto the body by the clamp,
    // so the spots above and below the body are tried too, the centred one included.
    let centreX = view.width / 2;
    let candidates = [
      { x: anchor.x + sideAway * width * 0.28, y: preferredY },
      { x: anchor.x - sideAway * width * 0.28, y: preferredY },
      { x: centreX, y: preferredY },
      { x: anchor.x + sideAway * near, y: anchor.y - height * 0.2 },
      { x: anchor.x - sideAway * near, y: anchor.y - height * 0.2 },
      { x: anchor.x + sideAway * width * 0.28, y: otherY },
      { x: anchor.x - sideAway * width * 0.28, y: otherY },
      { x: centreX, y: otherY },
    ].map((c) => ({ x: fitX(c.x), y: fitY(c.y) }));
    // The cloud never covers what is marked, nor the robot's own body.
    let drawn = Math.max(scale, 0.02);
    let body = {
      left: centre.x - (extent.left * drawn + 6),
      right: centre.x + (extent.right * drawn + 6),
      top: centre.y - (extent.top * drawn + 6),
      bottom: centre.y + (extent.bottom * drawn + 6),
    };
    let zones = [...focusZones(time), body];
    let covered = (c) => zones.reduce((sum, zone) => sum + overlapArea(c.x, c.y, width, height, zone, 8), 0);
    // Keep the spot already in use while it stays clear and close to the robot, so the cloud does not hop; the
    // centred spots do not move with the robot, so a robot that flew off must not leave its cloud behind.
    let away = (c) => Math.hypot(c.x - anchor.x, c.y - anchor.y);
    let kept = candidates[cloudState.slot ?? 0];
    let chosen = candidates[0];
    if (kept && covered(kept) === 0 && away(kept) <= near * 1.6) chosen = kept;
    else {
      // A little overlap with the marked area costs less than a cloud far from the robot that speaks it.
      let best = null;
      candidates.forEach((c, index) => {
        let cost = covered(c) + away(c) * Math.max(8, width * height * 0.006);
        if (!best || cost < best.cost - 1) best = { c, index, cost };
      });
      chosen = best.c;
      cloudState.slot = best.index;
    }
    let targetX = chosen.x;
    let targetY = chosen.y;
    if (!cloudState.ready || media.matches) {
      cloudState.x = targetX;
      cloudState.y = targetY;
      cloudState.ready = true;
    } else {
      let follow = 1 - Math.exp(-dt / 0.22);
      cloudState.x += (targetX - cloudState.x) * follow;
      cloudState.y += (targetY - cloudState.y) * follow;
    }
    // The lagging cloud slides out of the robot's body along the ray from its centre,
    // so it never covers the robot and never jumps.
    // Its size eases too: a text change that resizes the cloud must not shove it.
    if (!cloudState.reachReady || media.matches) {
      cloudState.reachW = width;
      cloudState.reachH = height;
      cloudState.reachReady = true;
    } else {
      let grow = 1 - Math.exp(-dt / 0.22);
      cloudState.reachW += (width - cloudState.reachW) * grow;
      cloudState.reachH += (height - cloudState.reachH) * grow;
    }
    let halfBody = Math.max(extent.left, extent.right, extent.top, extent.bottom) * drawn + 6;
    let vx = cloudState.x - centre.x;
    let vy = cloudState.y - centre.y;
    let reachX = halfBody + cloudState.reachW / 2 + 8;
    let reachY = halfBody + cloudState.reachH / 2 + 8;
    if (Math.abs(vx) < reachX && Math.abs(vy) < reachY) {
      let k = Infinity;
      if (Math.abs(vx) > 1e-6) k = Math.min(k, reachX / Math.abs(vx));
      if (Math.abs(vy) > 1e-6) k = Math.min(k, reachY / Math.abs(vy));
      if (k === Infinity) cloudState.y = centre.y - reachY;
      else {
        cloudState.x = centre.x + vx * k;
        cloudState.y = centre.y + vy * k;
      }
    }
    let wobble = media.matches ? 0 : Math.sin(time / 480) * 2.2;
    let squash = media.matches ? 0 : Math.sin(time / 700) * 0.012;
    // Cartoon pop: the cloud overshoots its size while it grows in.
    let overshoot = cloudState.scale + Math.sin(cloudState.scale * Math.PI) * 0.14;
    cloud.style.opacity = String(Math.min(1, cloudState.scale * 1.4));
    cloud.style.transform = `translate(${cloudState.x - width / 2}px, ${cloudState.y - height / 2 + wobble}px) scale(${overshoot * (1 + squash)}, ${overshoot * (1 - squash)})`;
    // Thought-bubble puffs trail from the avatar up to the cloud.
    let toward = Math.hypot(cloudState.x - anchor.x, cloudState.y - anchor.y) || 1;
    let from = {
      x: anchor.x + (cloudState.x - anchor.x) / toward * (collision + 6),
      y: anchor.y + (cloudState.y - anchor.y) / toward * (collision + 6),
    };
    let faceX = anchor.x - cloudState.x;
    let faceY = anchor.y - cloudState.y;
    let faceScale = Math.min((width / 2) / (Math.abs(faceX) || 1e-6), (height / 2) / (Math.abs(faceY) || 1e-6), 1);
    let to = { x: cloudState.x + faceX * faceScale, y: cloudState.y + faceY * faceScale };
    puffs.forEach((puff, index) => {
      let t = 0.2 + index * 0.27;
      puff.style.opacity = String(Math.min(1, cloudState.scale * 1.4));
      puff.style.transform = `translate(${from.x + (to.x - from.x) * t}px, ${from.y + (to.y - from.y) * t + wobble * t}px) scale(${cloudState.scale})`;
    });
  };

  return {
    setPhrase,
    markWord,
    place,
    // For the trace: where the cloud is while it is shown.
    sample: () => (cloudState.scale > 0.5
      ? { x: cloudState.x, y: cloudState.y, w: cloudState.width, h: cloudState.height }
      : null),
    hide() {
      cloud.style.opacity = '0';
      puffs.forEach((puff) => { puff.style.opacity = '0'; });
    },
    remove() {
      cloud.remove();
      puffs.forEach((puff) => puff.remove());
    },
  };
}
