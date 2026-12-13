// A canvas and a WebGL2 stand-in for Node tests of drawing code: the context logs every call by name and the canvas
// records its listeners and counts the contexts asked of it.

/** A canvas that records its listeners and refuses a context of its own. */
export function fakeCanvas(width, height) {
  let listeners = new Map();
  return {
    width,
    height,
    clientWidth: width,
    clientHeight: height,
    contexts: 0,
    listeners,
    getContext() {
      this.contexts += 1;
      return null;
    },
    addEventListener(type, listener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(listener);
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener);
      if (!listeners.get(type)?.size) listeners.delete(type);
    },
    /** Calls the listeners of an event type, as the browser would. */
    dispatch(type) {
      let event = { preventDefault() {} };
      for (let listener of [...(listeners.get(type) ?? [])]) listener(event);
    },
  };
}

/** A WebGL2 stand-in that logs every call by name, for the context a scene host made on `canvas`. */
export function recordingGl(canvas) {
  let log = [];
  let gl = new Proxy({}, {
    get(_, name) {
      if (name === 'canvas') return canvas;
      if (typeof name !== 'string') return undefined;
      if (/^[A-Z0-9_]+$/.test(name)) return name;
      return (...args) => {
        log.push(name === 'bindFramebuffer' ? `bindFramebuffer(${args[1] === null ? 'default' : 'offscreen'})` : name);
        if (name === 'getShaderParameter' || name === 'getProgramParameter') return true;
        if (name === 'checkFramebufferStatus') return 'FRAMEBUFFER_COMPLETE';
        if (name === 'getExtension') return null;
        if (name.startsWith('get') && name.endsWith('InfoLog')) return '';
        return {};
      };
    },
  });
  return {
    gl,
    log,
  };
}

/** Whether a logged frame clears the host's drawing buffer, rather than an offscreen mask buffer. */
export function clearsDefault(log) {
  return defaultClears(log) > 0;
}

/** How many times a log clears the default drawing buffer. */
export function defaultClears(log) {
  let bound = 'default';
  return log.filter((call) => {
    if (call.startsWith('bindFramebuffer(')) bound = call.slice('bindFramebuffer('.length, -1);
    return call === 'clear' && bound === 'default';
  }).length;
}
