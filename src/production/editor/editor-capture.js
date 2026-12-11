// Screenshots of the editor for an agent. The page cannot read its own pixels, so a person lets it capture this tab
// once (the browser asks; Chrome's tab capture with `preferCurrentTab`), and each screenshot is a frame of that
// stream cut to the region asked for. The canvases of the viewport need no permission: their own pixels are read.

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

/** The next frame the stream delivers, so a capture shows the page after the change that preceded it. */
function nextFrame() {
  return new Promise((resolve) => {
    if (video?.requestVideoFrameCallback) video.requestVideoFrameCallback(() => resolve(undefined));
    else setTimeout(resolve, 100);
  });
}

/**
 * The desktop app's own window snapshot (desktop/src-tauri, `capture_webview`): no consent prompt, since the app
 * captures only its own page. Absent in a browser.
 */
const desktopInvoke = /** @type {any} */ (globalThis).__TAURI__?.core?.invoke ?? null;

export const tabCapture = {
  /** @type {(() => void) | null} called when capture turns on or off, also from the browser's own stop button */
  onchange: null,

  get granted() {
    return Boolean(desktopInvoke) || Boolean(stream?.getVideoTracks().some((track) => track.readyState === 'live'));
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
    if (desktopInvoke) {
      return desktopInvoke('capture_webview', {
        rect: rect ?? null,
      });
    }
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

/**
 * A canvas's own pixels: the layer viewport at the source's resolution, or the avatar as drawn (its drawing buffer
 * follows its displayed size, so the viewport zoom raises it). A WebGL canvas keeps its picture only until the
 * frame is shown, so it is read in an animation frame after the avatar has drawn.
 *
 * @param {HTMLCanvasElement} canvas
 */
export function captureCanvas(canvas) {
  if (canvas.getContext('2d')) return Promise.resolve(encode(canvas));
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve(encode(canvas)));
  });
}
