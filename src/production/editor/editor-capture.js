// Screenshots of the editor for an agent. The page cannot read its own pixels, so a person lets it capture this tab
// once (the browser asks; Chrome's tab capture with `preferCurrentTab`), and each screenshot is a frame of that
// stream cut to the region asked for. The canvases of the viewport need no permission: their own pixels are read.

import { captureWebview, isDesktop } from 'symbiote-ui/desktop';

/** @type {MediaStream | null} */
let stream = null;
/** @type {HTMLVideoElement | null} */
let video = null;

/**
 * @param {HTMLCanvasElement} canvas
 */
function encode(canvas) {
  return {
    mimeType: 'image/png',
    width: canvas.width,
    height: canvas.height,
    dataUrl: canvas.toDataURL('image/png'),
  };
}

/** How long a capture waits for a new frame before it takes the last one. */
const FRAME_WAIT_MS = 500;

/**
 * The next frame the stream delivers, so a capture shows the page after the change that preceded it. A tab that does
 * not change delivers no new frame, so after a while the last frame is the current page.
 */
function nextFrame() {
  return new Promise((resolve) => {
    setTimeout(resolve, video?.requestVideoFrameCallback ? FRAME_WAIT_MS : 100);
    video?.requestVideoFrameCallback?.(() => resolve(undefined));
  });
}


export const tabCapture = {
  /** @type {(() => void) | null} called when capture turns on or off, also from the browser's own stop button */
  onchange: null,

  get granted() {
    return isDesktop() || Boolean(stream?.getVideoTracks().some((track) => track.readyState === 'live'));
  },

  /** Asks the browser to capture this tab; it needs a person's click (user activation) and their consent. */
  async allow() {
    if (this.granted) return true;
    stream = await navigator.mediaDevices.getDisplayMedia(/** @type {any} */ ({
      video: {
        displaySurface: 'browser',
        // The tab at the device's pixels, so a region keeps its detail.
        width: {
          ideal: Math.round(globalThis.innerWidth * globalThis.devicePixelRatio),
        },
        height: {
          ideal: Math.round(globalThis.innerHeight * globalThis.devicePixelRatio),
        },
      },
      audio: false,
      preferCurrentTab: true,
      selfBrowserSurface: 'include',
    }));
    video = document.createElement('video');
    video.muted = true;
    video.srcObject = stream;
    await video.play();
    stream.getVideoTracks()[0].addEventListener('ended', () => this.stop());
    this.onchange?.();
    return true;
  },

  stop() {
    for (let track of stream?.getTracks() ?? []) track.stop();
    stream = null;
    video = null;
    this.onchange?.();
  },

  /**
   * A region of the page, in CSS pixels of the viewport, at the stream's resolution (the device's pixels).
   *
   * @param {{ x: number, y: number, width: number, height: number }} [rect] the whole page when left out
   */
  async region(rect) {
    // The desktop app snapshots its own window: no consent prompt, since it captures only its own page.
    if (isDesktop()) return captureWebview(rect);
    if (!this.granted || !video) throw new Error('tab capture is off: a person turns it on in Settings (Allow screenshots of this tab)');
    await nextFrame();
    let ratioX = video.videoWidth / globalThis.innerWidth;
    let ratioY = video.videoHeight / globalThis.innerHeight;
    let area = rect ?? {
      x: 0,
      y: 0,
      width: globalThis.innerWidth,
      height: globalThis.innerHeight,
    };
    let x = Math.max(0, Math.round(area.x * ratioX));
    let y = Math.max(0, Math.round(area.y * ratioY));
    let canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.min(video.videoWidth - x, Math.round(area.width * ratioX)));
    canvas.height = Math.max(1, Math.min(video.videoHeight - y, Math.round(area.height * ratioY)));
    canvas.getContext('2d')?.drawImage(video, x, y, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
    return encode(canvas);
  },
};

/** How long a canvas capture waits for an animation frame before it reports that the page is not drawing. */
export const DRAW_WAIT_MS = 3000;

/**
 * A canvas's own pixels: the layer viewport at the source's resolution, or the avatar as drawn (its drawing buffer
 * follows its displayed size, so the viewport zoom raises it). A WebGL canvas keeps its picture only until the
 * frame is shown, so it is read in an animation frame after the avatar has drawn. A page the browser gives no
 * animation frames draws nothing to read, which is reported after a while instead of waiting for the relay's timeout.
 *
 * @param {HTMLCanvasElement} canvas
 */
export function captureCanvas(canvas) {
  if (canvas.getContext('2d')) return Promise.resolve(encode(canvas));
  return new Promise((resolve, reject) => {
    let timer = setTimeout(() => {
      cancelAnimationFrame(frame);
      reject(new Error(`the page drew no frame in ${DRAW_WAIT_MS / 1000} s: the browser is not drawing it now (a hidden window or a sleeping display); try again`));
    }, DRAW_WAIT_MS);
    let frame = requestAnimationFrame(() => {
      clearTimeout(timer);
      resolve(encode(canvas));
    });
  });
}
