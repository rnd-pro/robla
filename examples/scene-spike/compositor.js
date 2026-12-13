// Spike of a shared scene compositor: one WebGL2 context on one canvas draws a scene's plates, fog sheets and avatars
// in depth order. Avatars are the engine's own skeletal avatars, hosted in that context (createSkeletalAvatar with
// `gl`), so there is one renderer, one context and one frame loop. Plates and fog are two small programs of the
// compositor. The scene is a `robla-scene-v0` document (see clay-forest.scene.json); this file is a measurement spike,
// not the runtime.
import { createSkeletalAvatar, loadAvatar } from '../../src/avatar/avatar.js';

const QUAD_VERTEX = `#version 300 es
layout(location = 0) in vec2 a_unit;
uniform vec4 u_rect;
uniform vec2 u_resolution;
out vec2 v_uv;
void main() {
  v_uv = a_unit;
  vec2 pixel = u_rect.xy + a_unit * u_rect.zw;
  gl_Position = vec4(pixel / u_resolution * 2.0 - 1.0, 0.0, 1.0) * vec4(1.0, -1.0, 1.0, 1.0);
}`;

const PLATE_FRAGMENT = `#version 300 es
precision mediump float;
uniform sampler2D u_plate;
uniform vec3 u_haze;
uniform float u_hazeAmount;
in vec2 v_uv;
out vec4 o;
void main() {
  vec4 colour = texture(u_plate, v_uv);
  o = vec4(mix(colour.rgb, u_haze * colour.a, u_hazeAmount), colour.a);
}`;

const FOG_FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 u_resolution;
uniform vec2 u_shift;
uniform float u_time;
uniform vec3 u_colour;
uniform vec3 u_band;
out vec4 o;
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
void main() {
  vec2 uv = gl_FragCoord.xy / u_resolution.y;
  vec2 p = uv * 3.0 + u_shift + vec2(u_time * 0.04, 0.0);
  float n = 0.5 * noise(p) + 0.25 * noise(p * 2.1 + 3.7) + 0.125 * noise(p * 4.3 - 1.3);
  float y = 1.0 - gl_FragCoord.y / u_resolution.y;
  float band = smoothstep(u_band.x - u_band.y, u_band.x, y) * (1.0 - smoothstep(u_band.x + u_band.y, u_band.x + 2.0 * u_band.y, y));
  float a = clamp(band * (0.55 + 0.9 * n) * u_band.z, 0.0, 1.0);
  o = vec4(u_colour * a, a);
}`;

function program(gl, fragment) {
  let made = gl.createProgram();
  let stages = {
    [gl.VERTEX_SHADER]: QUAD_VERTEX,
    [gl.FRAGMENT_SHADER]: fragment,
  };
  for (let [type, source] of Object.entries(stages)) {
    type = Number(type);
    let shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(made, shader);
  }
  gl.linkProgram(made);
  if (!gl.getProgramParameter(made, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(made));
  let uniforms = {};
  let count = gl.getProgramParameter(made, gl.ACTIVE_UNIFORMS);
  for (let k = 0; k < count; k += 1) {
    let { name } = gl.getActiveUniform(made, k);
    uniforms[name] = gl.getUniformLocation(made, name);
  }
  return {
    made,
    uniforms,
  };
}

const ease = (t) => t * t * (3 - 2 * t);

/**
 * The value of keyframed fields at `timeMs`: each key `{ atMs, ...fields }`, eased between neighbours.
 *
 * @param {Array<Record<string, number>>} keys
 * @param {number} timeMs
 */
export function sampleKeys(keys, timeMs) {
  if (!keys?.length) return {};
  let next = keys.findIndex((key) => key.atMs > timeMs);
  if (next === -1) return keys.at(-1);
  if (next === 0) return keys[0];
  let from = keys[next - 1];
  let to = keys[next];
  let t = ease((timeMs - from.atMs) / (to.atMs - from.atMs));
  return Object.fromEntries(Object.keys(to).map((field) => [field, (from[field] ?? 0) + ((to[field] ?? 0) - (from[field] ?? 0)) * t]));
}

/**
 * Where a placed item at `depth` is drawn for the camera: its rest rectangle in stage units, scaled around the stage
 * centre by the dolly and shifted by the camera's pan, which is given in stage units at the focus depth.
 */
export function project({ x, y, width, height, depth, parallax = 1 }, camera, stage) {
  let k = depth / (depth - camera.z);
  let shift = (camera.focus / (depth - camera.z)) * parallax;
  let cx = stage.width / 2;
  let cy = stage.height / 2;
  return {
    x: cx + (x - cx) * k - camera.x * shift,
    y: cy + (y - cy) * k - camera.y * shift,
    width: width * k,
    height: height * k,
  };
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {any} scene a `robla-scene-v0` document
 * @param {{ base: URL, reducedMotion?: boolean, sync?: boolean }} options `base` resolves the scene's file references;
 *   `sync` waits for the GPU after each frame (a 1-pixel read), so the frame's CPU time includes the GPU's work
 */
export async function createSceneCompositor(canvas, scene, { base, reducedMotion = false, sync = false }) {
  let gl = canvas.getContext('webgl2', {
    premultipliedAlpha: true,
    alpha: false,
    antialias: false,
  });
  if (!gl) return null;
  let plates = program(gl, PLATE_FRAGMENT);
  let fog = program(gl, FOG_FRAGMENT);
  let quad = gl.createVertexArray();
  gl.bindVertexArray(quad);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  let textures = [];
  async function upload(src) {
    let picture = new Image();
    picture.src = new URL(src, base).href;
    await picture.decode();
    let texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    textures.push({
      src,
      width: picture.naturalWidth,
      height: picture.naturalHeight,
      mipmapped: true,
    });
    return {
      texture,
      aspect: picture.naturalHeight / picture.naturalWidth,
    };
  }

  let layers = await Promise.all(scene.layers.map(async (layer) => ({
    ...layer,
    kind: 'plate',
    ...(await upload(layer.src)),
  })));
  let actors = await Promise.all(scene.actors.map(async (actor) => {
    let loaded = await loadAvatar(new URL(actor.src, base).href, {
      pixelsPerUnit: (avatar) => (actor.height / avatar.canvas.height) * (globalThis.devicePixelRatio || 1) * 1.6,
      maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    });
    textures.push({
      src: actor.src,
      width: loaded.atlas.naturalWidth,
      height: loaded.atlas.naturalHeight,
      mipmapped: true,
    });
    let live = createSkeletalAvatar({
      gl,
      avatar: loaded.avatar,
      atlas: loaded.atlas,
      sha256: loaded.sha256,
      reducedMotion,
    });
    return {
      ...actor,
      kind: 'actor',
      avatar: loaded.avatar,
      live,
    };
  }));
  let sheets = (scene.atmosphere?.fog ?? []).map((sheet) => ({
    ...sheet,
    kind: 'fog',
  }));
  let items = [...layers, ...actors, ...sheets].sort((a, b) => b.depth - a.depth);

  let pointer = {
    x: 0,
    y: 0,
    eased: [0, 0],
  };
  canvas.addEventListener('pointermove', (event) => {
    let box = canvas.getBoundingClientRect();
    pointer.x = ((event.clientX - box.left) / box.width) * 2 - 1;
    pointer.y = ((event.clientY - box.top) / box.height) * 2 - 1;
  });

  let composition = () => (canvas.width < canvas.height ? 'portrait' : 'desktop');
  let placed = (item, name) => ({
    ...item,
    ...scene.compositions[name].place?.[item.id],
  });

  let stats = {
    intervals: [],
    cpu: [],
    firstFrameAt: null,
    lastAt: null,
  };
  let lost = false;
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    lost = true;
  });
  let started = null;
  let frame = 0;

  let sized = '';
  function resize() {
    let dpr = globalThis.devicePixelRatio || 1;
    let width = Math.max(1, Math.round(canvas.clientWidth * dpr));
    let height = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (`${width}x${height}` === sized) return;
    sized = `${width}x${height}`;
    canvas.width = width;
    canvas.height = height;
    actors.forEach((actor) => actor.live.setBufferSize(width, height));
  }

  function draw(now) {
    let name = composition();
    let setup = scene.compositions[name];
    let timeMs = reducedMotion ? setup.restAtMs ?? 0 : (now - started) % scene.durationMs;
    let reach = reducedMotion ? 0 : scene.interaction?.pointer?.reach ?? 0;
    pointer.eased = [
      pointer.eased[0] + (pointer.x * reach - pointer.eased[0]) * 0.08,
      pointer.eased[1] + (pointer.y * reach - pointer.eased[1]) * 0.08,
    ];
    let key = sampleKeys(setup.camera.keys, timeMs);
    let camera = {
      x: key.x + pointer.eased[0],
      y: key.y + pointer.eased[1],
      z: key.z,
      focus: setup.camera.focusDepth,
    };
    let stage = setup.stage;
    let fit = Math.max(canvas.width / stage.width, canvas.height / stage.height);
    let offset = {
      x: (canvas.width - stage.width * fit) / 2,
      y: (canvas.height - stage.height * fit) / 2,
    };
    let toBuffer = (rect) => [
      offset.x + rect.x * fit,
      offset.y + rect.y * fit,
      rect.width * fit,
      rect.height * fit,
    ];

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(...scene.atmosphere.clear, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    for (let item of items) {
      let at = placed(item, name);
      if (item.kind === 'plate') {
        let drift = reducedMotion ? {} : sampleKeys(at.keys, timeMs);
        let rect = project({
          ...at,
          x: at.x + (drift.dx ?? 0),
          height: at.width * item.aspect,
        }, camera, stage);
        gl.useProgram(plates.made);
        gl.uniform4f(plates.uniforms.u_rect, ...toBuffer(rect));
        gl.uniform2f(plates.uniforms.u_resolution, canvas.width, canvas.height);
        gl.uniform3f(plates.uniforms.u_haze, ...scene.atmosphere.haze.colour);
        gl.uniform1f(plates.uniforms.u_hazeAmount, Math.min(scene.atmosphere.haze.max, at.depth * scene.atmosphere.haze.perDepth));
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, item.texture);
        gl.uniform1i(plates.uniforms.u_plate, 0);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.bindVertexArray(quad);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      } else if (item.kind === 'actor') {
        let rect = project({
          x: at.x - (at.height * item.avatar.canvas.width) / item.avatar.canvas.height / 2,
          y: at.bottom - at.height,
          width: (at.height * item.avatar.canvas.width) / item.avatar.canvas.height,
          height: at.height,
          depth: at.depth,
        }, camera, stage);
        let [left, top, , tall] = toBuffer(rect);
        let scale = tall / item.avatar.canvas.height;
        item.live.setView({
          x: -left / scale,
          y: -top / scale,
          width: canvas.width / scale,
          height: canvas.height / scale,
        });
        item.live.drawFrame(now);
      } else {
        gl.useProgram(fog.made);
        gl.uniform4f(fog.uniforms.u_rect, 0, 0, canvas.width, canvas.height);
        gl.uniform2f(fog.uniforms.u_resolution, canvas.width, canvas.height);
        gl.uniform2f(fog.uniforms.u_shift, (-camera.x * setup.camera.focusDepth) / at.depth / stage.width, 0);
        gl.uniform1f(fog.uniforms.u_time, reducedMotion ? 0 : timeMs / 1000);
        gl.uniform3f(fog.uniforms.u_colour, ...at.colour);
        gl.uniform3f(fog.uniforms.u_band, at.band[0], at.band[1], at.density);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.bindVertexArray(quad);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }
    gl.bindVertexArray(null);
    if (sync) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  }

  function loop(now) {
    frame = requestAnimationFrame(loop);
    if (lost) return;
    started ??= now;
    resize();
    let begin = performance.now();
    draw(now);
    stats.cpu.push(performance.now() - begin);
    if (stats.lastAt !== null) stats.intervals.push(now - stats.lastAt);
    stats.lastAt = now;
    stats.firstFrameAt ??= performance.now();
  }
  frame = requestAnimationFrame(loop);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      cancelAnimationFrame(frame);
      stats.lastAt = null;
    } else {
      frame = requestAnimationFrame(loop);
    }
  });

  return {
    gl,
    stats,
    textures,
    /** Starts the frame statistics again. */
    reset() {
      stats.intervals = [];
      stats.cpu = [];
      stats.lastAt = null;
    },
    /** Texture memory in bytes: each texture's RGBA level 0 plus a third for its mipmaps. */
    textureBytes: () => textures.reduce((sum, texture) => sum + texture.width * texture.height * 4 * (texture.mipmapped ? 4 / 3 : 1), 0),
  };
}
