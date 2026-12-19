// WebGL2 drawing of a rig's output. Layers are drawn in order with their blend mode and opacity; a layer with a
// `clip` is masked by the alpha of the clipping layer, rendered into an offscreen buffer of the same size, so
// the mask edge is soft. The atlas is premultiplied when it is uploaded (filtering then never mixes in the colour of
// transparent pixels, so raster parts get no dark or light fringes) and mipmapped (a large atlas drawn small stays
// smooth). Pure GL: no timers, no DOM beyond the canvas it is given.

import { CUT_OVERLAP_PX, pinBottomCut } from './cut.js';
import { effectParams } from './effects.js';
import { placeAvatar } from './layout.js';

const VERTEX = `#version 300 es
layout(location = 0) in vec2 a_position;
layout(location = 1) in vec2 a_uv;
uniform vec4 u_xform;
out vec2 v_uv;
void main() {
  v_uv = a_uv;
  gl_Position = vec4(a_position * vec2(u_xform.x, u_xform.z) + vec2(u_xform.y, u_xform.w), 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision mediump float;
uniform sampler2D u_atlas;
uniform float u_opacity;
in vec2 v_uv;
out vec4 o;
void main() {
  o = texture(u_atlas, v_uv) * u_opacity;
}`;

const MASKED_FRAGMENT = `#version 300 es
precision mediump float;
uniform sampler2D u_atlas;
uniform sampler2D u_mask;
uniform float u_opacity;
uniform vec2 u_resolution;
in vec2 v_uv;
out vec4 o;
void main() {
  float m = texture(u_mask, gl_FragCoord.xy / u_resolution).a;
  o = texture(u_atlas, v_uv) * (u_opacity * m);
}`;

const STEAM_FRAGMENT = `#version 300 es
precision highp float;
uniform float u_opacity;
uniform float u_time;
uniform vec4 u_uvRect;
uniform vec3 u_color;
uniform vec4 u_params; // [speed, curl, density, width]
uniform float u_trail[16]; // historical (emitX - currentX) / width from rise=0 (now) to rise=1 (past)
in vec2 v_uv;
out vec4 o;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = rot * p * 2.02 + vec2(17.3, 9.1);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 uv = clamp((v_uv - u_uvRect.xy) / max(u_uvRect.zw, vec2(1e-5)), 0.0, 1.0);
  float rise = 1.0 - uv.y; // 0 at mug rim (bottom), 1 at top
  float speed = u_params.x;
  float curl = u_params.y;
  float density = u_params.z;
  float t = u_time * speed;

  // Lagrangian emitter history: each height rise was emitted in the past and stays at its world X,
  // completely detached from the mug's current movement.
  float halfWidth = mix(0.20, 0.44, smoothstep(0.0, 1.0, rise));
  float idx = clamp(rise, 0.0, 1.0) * 15.0;
  int i0 = int(floor(idx));
  int i1 = min(15, i0 + 1);
  float t0 = 0.0;
  float t1 = 0.0;
  for (int i = 0; i < 16; i++) {
    if (i == i0) t0 = u_trail[i];
    if (i == i1) t1 = u_trail[i];
  }
  float trailOffset = mix(t0, t1, fract(idx));
  float sway = sin(rise * 3.8 - t * 1.4) * 0.045 * rise + trailOffset;
  float dx = abs((uv.x - 0.5) - sway) / halfWidth;
  float horiz = 1.0 - smoothstep(0.2, 1.0, dx);
  float vert = smoothstep(0.0, 0.16, rise) * (1.0 - smoothstep(0.45, 1.0, rise));

  // Domain-warped FBM for organic curling wisps.
  vec2 p = vec2((uv.x - 0.5) * 3.2, uv.y * 2.6 + t * 1.35);
  vec2 q = vec2(
    fbm(p + vec2(0.0, t * 0.45)),
    fbm(p + vec2(5.2, 1.3 + t * 0.35))
  );
  float wispA = fbm(p + curl * (q - 0.5));
  float wispB = fbm(p * 1.65 - vec2(0.4, -t * 0.55) + 0.7 * curl * (q - 0.5));
  float wisps = smoothstep(0.34, 0.82, mix(wispA, wispB, 0.45));

  float a = clamp(horiz * vert * wisps * density * u_opacity, 0.0, 1.0);
  o = vec4(u_color * a, a);
}`;

/** Premultiplied-alpha blend factors per blend mode: [srcRGB, dstRGB, srcAlpha, dstAlpha] as GL names. */
const BLEND = {
  normal: ['ONE', 'ONE_MINUS_SRC_ALPHA', 'ONE', 'ONE_MINUS_SRC_ALPHA'],
  multiply: ['DST_COLOR', 'ONE_MINUS_SRC_ALPHA', 'ONE', 'ONE_MINUS_SRC_ALPHA'],
  screen: ['ONE', 'ONE_MINUS_SRC_COLOR', 'ONE', 'ONE_MINUS_SRC_ALPHA'],
  add: ['ONE', 'ONE', 'ONE', 'ONE'],
};

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`avatar shader: ${log}`);
  }
  return shader;
}

function link(gl, fragmentSource) {
  const program = gl.createProgram();
  const shaders = [compile(gl, gl.VERTEX_SHADER, VERTEX), compile(gl, gl.FRAGMENT_SHADER, fragmentSource)];
  shaders.forEach((shader) => gl.attachShader(program, shader));
  gl.linkProgram(program);
  shaders.forEach((shader) => gl.deleteShader(shader));
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(`avatar program: ${log}`);
  }
  return program;
}

/**
 * @param {{
 *   canvas?: HTMLCanvasElement,
 *   gl?: WebGL2RenderingContext,
 *   rig: ReturnType<typeof import('./rig.js').createRig>,
 *   size: { width: number, height: number },
 *   atlas: TexImageSource,
 *   view?: { x: number, y: number, width: number, height: number },
 *   cuts?: Map<string, import('./cut.js').BottomCut>,
 *   mask?: () => { texture: WebGLTexture, framebuffer: WebGLFramebuffer },
 *   target?: () => WebGLFramebuffer | null,
 * }} options `size` is the avatar's own canvas size in its units. `view` is the region shown, in the same units
 * (default: the whole canvas); it is fitted into the canvas, centred. A view larger than the avatar's canvas keeps
 * a pose that reaches past its edges from being cut; one that ends above the bottom sinks the figure into the
 * page's edge. `cuts` are the layers that end in a bottom cut (see cut.js): near the bottom edge of the canvas the
 * figure stands on it and the cut is drawn reaching past it, so no gap opens under the body. `gl` is a context the
 * renderer shares with a host that draws a scene around it, instead of one of its own on `canvas`: it then draws over
 * what the host drew before it without clearing, leaves the canvas size to the host (`resize` takes the host's drawing
 * buffer size) and rebuilds its own resources when the host's canvas restores a lost context. `mask` gives a host's
 * mask buffer the size of the drawing buffer, shared by the avatars it hosts, in place of one of the renderer's own.
 * `target` gives the framebuffer a host has the avatar drawn into, the size of the drawing buffer (null: the canvas).
 */
export function createAvatarRenderer({ canvas, gl: shared, rig, size, atlas, view: shown, cuts = new Map(), mask: hostMask = null, target = () => null }) {
  let view = shown ?? { x: 0, y: 0, width: size.width, height: size.height };
  const gl = shared ?? canvas.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false });
  if (!gl) throw new Error('avatar: WebGL2 is not available');
  const surface = shared ? /** @type {HTMLCanvasElement} */ (shared.canvas) : canvas;
  const layerInfo = rig.layers;
  let plain = null;
  let masked = null;
  let steam = null;
  let atlasTexture = null;
  let maskTexture = null;
  let maskBuffer = null;
  let layers = [];
  let lost = false;
  let width = surface.width;
  let height = surface.height;

  function build() {
    plain = link(gl, FRAGMENT);
    masked = link(gl, MASKED_FRAGMENT);
    steam = link(gl, STEAM_FRAGMENT);
    atlasTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, atlasTexture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    for (const [param, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) {
      gl.texParameteri(gl.TEXTURE_2D, param, value);
    }
    const anisotropic = gl.getExtension('EXT_texture_filter_anisotropic');
    if (anisotropic) {
      const max = gl.getParameter(anisotropic.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
      gl.texParameterf(gl.TEXTURE_2D, anisotropic.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, max));
    }
    layers = layerInfo.map((info) => {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const position = gl.createBuffer();
      const uv = gl.createBuffer();
      const index = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, position);
      gl.bufferData(gl.ARRAY_BUFFER, info.vertexCount * 8, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, uv);
      gl.bufferData(gl.ARRAY_BUFFER, info.vertexCount * 8, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, info.indices, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      return { vao, position, uv, index, count: info.indices.length, frame: null };
    });
    resizeMask();
  }

  function freeMask() {
    if (hostMask) return;
    if (maskTexture) gl.deleteTexture(maskTexture);
    if (maskBuffer) gl.deleteFramebuffer(maskBuffer);
    maskTexture = null;
    maskBuffer = null;
  }

  function resizeMask() {
    if (hostMask) return;
    freeMask();
    maskTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, maskTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    maskBuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, maskBuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, maskTexture, 0);
    const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!complete) throw new Error('avatar: mask buffer is incomplete');
  }

  function setBlend(mode) {
    const [sr, dr, sa, da] = BLEND[mode] ?? BLEND.normal;
    gl.blendFuncSeparate(gl[sr], gl[dr], gl[sa], gl[da]);
  }

  /** Where the avatar is drawn in the drawing buffer (see placeAvatar): the same for every layer of a frame. */
  const placement = () => placeAvatar(view, { width, height }, cuts);
  let xform = [1, 0, 1, 0];

  /** Maps the placement's buffer pixels to clip space (y down). */
  function clipTransform({ scale, x, y }) {
    return [(2 * scale) / width, (2 * x) / width - 1, (-2 * scale) / height, 1 - (2 * y) / height];
  }

  function drawLayer(index, program, opacity, blend, maskTarget) {
    const state = layers[index];
    gl.useProgram(program);
    gl.uniform4fv(gl.getUniformLocation(program, 'u_xform'), xform);
    gl.uniform1f(gl.getUniformLocation(program, 'u_opacity'), opacity);
    gl.uniform1i(gl.getUniformLocation(program, 'u_atlas'), 0);
    if (maskTarget !== null) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, maskTarget);
      gl.uniform1i(gl.getUniformLocation(program, 'u_mask'), 1);
      gl.uniform2f(gl.getUniformLocation(program, 'u_resolution'), width, height);
      gl.activeTexture(gl.TEXTURE0);
    }
    gl.bindTexture(gl.TEXTURE_2D, atlasTexture);
    setBlend(blend);
    gl.bindVertexArray(state.vao);
    gl.drawElements(gl.TRIANGLES, state.count, gl.UNSIGNED_SHORT, 0);
  }

  const steamLag = new Map();

  function drawSteam(out, time) {
    const state = layers[out.index];
    const pos = out.positions;
    const uvs = out.uvs;
    let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
    let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity;
    for (let j = 0; j < uvs.length; j += 2) {
      if (uvs[j] < u0) u0 = uvs[j];
      if (uvs[j] > u1) u1 = uvs[j];
      if (uvs[j + 1] < v0) v0 = uvs[j + 1];
      if (uvs[j + 1] > v1) v1 = uvs[j + 1];
      if (pos[j] < minX) minX = pos[j];
      if (pos[j] > maxX) maxX = pos[j];
      if (pos[j + 1] < minY) minY = pos[j + 1];
      if (pos[j + 1] > maxY) maxY = pos[j + 1];
    }
    // Anchor at the live bottom-center (mug rim), keep plume strictly upright in world space,
    // and compute horizontal inertia trail from lagged emitter X.
    let bx = 0, by = 0, bCount = 0;
    for (let j = 0; j < uvs.length; j += 2) {
      if (uvs[j + 1] >= v1 - (v1 - v0) * 0.05) {
        bx += pos[j];
        by += pos[j + 1];
        bCount += 1;
      }
    }
    const cx = bCount ? bx / bCount : (minX + maxX) * 0.5;
    const cy = bCount ? by / bCount : maxY;
    const pw = Math.max(1, maxX - minX);
    const ph = Math.max(1, maxY - minY);
    const cfg = effectParams(out.effect);
    const { speed } = cfg;
    // Lagrangian trail history: 16 samples of past emitter X spanning ~1.3s of rise time.
    let hist = steamLag.get(out.id);
    if (!hist) {
      hist = { xs: new Float32Array(16).fill(cx), lastT: time };
      steamLag.set(out.id, hist);
    }
    const sampleDt = 0.08 / Math.max(0.2, speed / 0.42);
    if (time - hist.lastT >= sampleDt) {
      for (let k = 15; k > 0; k -= 1) hist.xs[k] = hist.xs[k - 1];
      hist.xs[0] = cx;
      hist.lastT = time;
    } else {
      hist.xs[0] = cx;
    }
    // Widen quad horizontally to cover historical trail without clipping.
    const quadW = pw * 1.6;
    const trail = new Float32Array(16);
    for (let k = 0; k < 16; k += 1) {
      trail[k] = Math.max(-0.45, Math.min(0.45, (hist.xs[k] - cx) / quadW));
    }
    const upright = new Float32Array(pos.length);
    for (let j = 0; j < uvs.length; j += 2) {
      const lu = (uvs[j] - u0) / Math.max(1e-5, u1 - u0);
      const lv = (uvs[j + 1] - v0) / Math.max(1e-5, v1 - v0);
      upright[j] = cx + (lu - 0.5) * quadW;
      upright[j + 1] = cy - (1 - lv) * ph;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, state.position);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, upright);

    const col = cfg.color;
    gl.useProgram(steam);
    gl.uniform4fv(gl.getUniformLocation(steam, 'u_xform'), xform);
    gl.uniform1f(gl.getUniformLocation(steam, 'u_opacity'), out.opacity);
    gl.uniform1f(gl.getUniformLocation(steam, 'u_time'), time + cfg.seed);
    gl.uniform4f(gl.getUniformLocation(steam, 'u_uvRect'), u0, v0, u1 - u0, v1 - v0);
    gl.uniform3f(gl.getUniformLocation(steam, 'u_color'), col[0], col[1], col[2]);
    gl.uniform4f(gl.getUniformLocation(steam, 'u_params'), speed, cfg.curl, cfg.density, 0);
    gl.uniform1fv(gl.getUniformLocation(steam, 'u_trail'), trail);
    setBlend(out.blend);
    gl.bindVertexArray(state.vao);
    gl.drawElements(gl.TRIANGLES, state.count, gl.UNSIGNED_SHORT, 0);
  }

  /** A layer's positions to draw: a bottom cut reaches past the drawing buffer's bottom edge. */
  function positionsOf(out, place) {
    const cut = cuts.get(out.id);
    if (!cut?.frames.has(out.frame)) return out.positions;
    return pinBottomCut(cut, out.positions, {
      edge: place.edge - place.drop,
      height: place.height,
      overlap: CUT_OVERLAP_PX / place.scale,
    });
  }

  function draw(outputs, time = 0) {
    if (lost || !plain) return;
    const place = placement();
    xform = clipTransform(place);
    // Upload first: a clipping layer may come after the layer it clips in draw order.
    outputs.forEach((out) => {
      const state = layers[out.index];
      gl.bindBuffer(gl.ARRAY_BUFFER, state.position);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, positionsOf(out, place));
      if (state.frame !== out.frame) {
        gl.bindBuffer(gl.ARRAY_BUFFER, state.uv);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, out.uvs);
        state.frame = out.frame;
      }
    });
    const output = target();
    gl.bindFramebuffer(gl.FRAMEBUFFER, output);
    gl.viewport(0, 0, width, height);
    gl.disable(gl.SCISSOR_TEST);
    gl.enable(gl.BLEND);
    if (!shared) {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    const byId = new Map(outputs.map((out) => [out.id, out.index]));
    const mask = hostMask?.() ?? { texture: maskTexture, framebuffer: maskBuffer };
    outputs.forEach((out) => {
      const i = out.index;
      if (out.opacity <= 0) return;
      if (out.effect?.kind === 'steam') {
        drawSteam(out, time);
      } else if (out.effect) {
        // An effect this renderer does not know is not drawn: its layer only holds a placeholder frame.
      } else if (out.clip !== null && byId.has(out.clip)) {
        const maskIndex = byId.get(out.clip);
        gl.bindFramebuffer(gl.FRAMEBUFFER, mask.framebuffer);
        gl.viewport(0, 0, width, height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        drawLayer(maskIndex, plain, 1, 'normal', null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, output);
        gl.viewport(0, 0, width, height);
        drawLayer(i, masked, out.opacity, out.blend, mask.texture);
      } else {
        drawLayer(i, plain, out.opacity, out.blend, null);
      }
    });
    gl.bindVertexArray(null);
  }

  const onLost = (event) => {
    event.preventDefault();
    lost = true;
  };
  const onRestored = () => {
    lost = false;
    build();
  };
  surface.addEventListener('webglcontextlost', onLost);
  surface.addEventListener('webglcontextrestored', onRestored);
  build();

  return {
    /** Sets the drawing-buffer size in pixels; the mask buffer follows it. */
    resize(nextWidth, nextHeight) {
      if (nextWidth === width && nextHeight === height) return;
      width = nextWidth;
      height = nextHeight;
      if (!shared) {
        canvas.width = nextWidth;
        canvas.height = nextHeight;
      }
      if (!lost && plain) resizeMask();
    },
    /** Shows another region from the next draw on. */
    setView(next) {
      view = next;
    },
    /** Where the avatar is drawn in the drawing buffer now (see placeAvatar). */
    placement,
    draw,
    dispose() {
      lost = true;
      surface.removeEventListener('webglcontextlost', onLost);
      surface.removeEventListener('webglcontextrestored', onRestored);
      if (!plain) return;
      for (const state of layers) {
        gl.deleteBuffer(state.position);
        gl.deleteBuffer(state.uv);
        gl.deleteBuffer(state.index);
        gl.deleteVertexArray(state.vao);
      }
      gl.deleteTexture(atlasTexture);
      gl.deleteProgram(plain);
      gl.deleteProgram(masked);
      gl.deleteProgram(steam);
      freeMask();
      plain = null;
      masked = null;
      steam = null;
      layers = [];
    },
  };
}
