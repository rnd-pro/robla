// The shared scene compositor: one WebGL2 context draws a scene's plates, fog sheets, dust and hosted avatars far to
// near, as flat cards in painter's order. Avatars are the engine's own (createSkeletalAvatar with `gl` and `mask`),
// drawn at their place in the order, so a page has one context, one renderer and one frame loop. Pure GL and
// geometry: no timers, fetches or DOM beyond the canvas of the context; the player owns the clock and the loading.
import { actorRect, layerRect, stageFit } from './geometry.js';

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
uniform float u_opacity;
in vec2 v_uv;
out vec4 o;
void main() {
  vec4 colour = texture(u_plate, v_uv);
  o = vec4(mix(colour.rgb, u_haze * colour.a, u_hazeAmount), colour.a) * u_opacity;
}`;

const FOG_FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 u_resolution;
uniform vec2 u_shift;
uniform float u_time;
uniform float u_drift;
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
  vec2 p = uv * 3.0 + u_shift + vec2(u_time * u_drift, 0.0);
  float n = 0.5 * noise(p) + 0.25 * noise(p * 2.1 + 3.7) + 0.125 * noise(p * 4.3 - 1.3);
  float y = 1.0 - gl_FragCoord.y / u_resolution.y;
  float band = smoothstep(u_band.x - u_band.y, u_band.x, y) * (1.0 - smoothstep(u_band.x + u_band.y, u_band.x + 2.0 * u_band.y, y));
  float a = clamp(band * (0.55 + 0.9 * n) * u_band.z, 0.0, 1.0);
  o = vec4(u_colour * a, a);
}`;

// Dust: one instanced draw of soft motes, seeded per instance, drifting over the stage and projected at its depth.
const DUST_VERTEX = `#version 300 es
layout(location = 0) in vec2 a_unit;
uniform vec2 u_resolution;
uniform vec3 u_fit;
uniform vec2 u_stage;
uniform vec2 u_shift;
uniform float u_k;
uniform vec2 u_size;
uniform vec2 u_drift;
uniform float u_time;
out vec2 v_unit;
out float v_alpha;
float hash(float n) {
  return fract(sin(n) * 43758.5453);
}
void main() {
  float i = float(gl_InstanceID);
  vec2 seed = vec2(hash(i * 1.17 + 0.3), hash(i * 2.41 + 1.7));
  vec2 wander = vec2(0.004 * sin(u_time * 0.9 + i), 0.006 * sin(u_time * 0.7 + i * 1.3));
  vec2 share = fract(seed + u_drift * u_time + wander) * 1.5 - 0.25;
  vec2 centre = u_stage * 0.5;
  vec2 at = centre + (share * u_stage - centre) * u_k - u_shift;
  float size = mix(u_size.x, u_size.y, hash(i * 3.7 + 2.9)) * u_k;
  vec2 pixel = u_fit.yz + (at + (a_unit - 0.5) * size) * u_fit.x;
  v_unit = a_unit;
  v_alpha = 0.35 + 0.65 * hash(i * 5.3 + 0.1);
  gl_Position = vec4(pixel / u_resolution * 2.0 - 1.0, 0.0, 1.0) * vec4(1.0, -1.0, 1.0, 1.0);
}`;

const DUST_FRAGMENT = `#version 300 es
precision mediump float;
uniform vec3 u_colour;
in vec2 v_unit;
in float v_alpha;
out vec4 o;
void main() {
  float d = length(v_unit - 0.5) * 2.0;
  float a = (1.0 - smoothstep(0.35, 1.0, d)) * v_alpha;
  o = vec4(u_colour * a, a);
}`;

function link(gl, vertex, fragment) {
  let made = gl.createProgram();
  let stages = [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ];
  for (let [type, source] of stages) {
    let shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`scene shader: ${gl.getShaderInfoLog(shader)}`);
    gl.attachShader(made, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(made);
  if (!gl.getProgramParameter(made, gl.LINK_STATUS)) throw new Error(`scene program: ${gl.getProgramInfoLog(made)}`);
  let uniforms = {};
  let count = gl.getProgramParameter(made, gl.ACTIVE_UNIFORMS);
  for (let k = 0; k < count; k += 1) {
    let name = gl.getActiveUniform(made, k)?.name;
    if (name) uniforms[name] = gl.getUniformLocation(made, name);
  }
  return {
    made,
    uniforms,
  };
}

/**
 * @typedef {{
 *   id: string,
 *   live: ReturnType<typeof import('../avatar/avatar.js').createSkeletalAvatar>,
 *   canvas: { width: number, height: number },
 * }} HostedActor
 */

/**
 * Draws a scene into a WebGL2 context. `images` are the decoded plate images by asset id; they are kept to upload
 * again when the context comes back after a loss. `actors` are avatars hosted in this context (created with its `gl`
 * and the compositor's `mask`), which rebuild their own resources on a restored context.
 *
 * @param {{
 *   gl: WebGL2RenderingContext,
 *   scene: import('./format.js').SceneDocument,
 *   images: Map<string, TexImageSource & { width: number, height: number }>,
 *   actors?: HostedActor[],
 * }} options
 */
export function createSceneCompositor({ gl, scene, images, actors = [] }) {
  let canvas = /** @type {HTMLCanvasElement} */ (gl.canvas);
  let programs = null;
  let quad = null;
  let textures = new Map();
  let mask = null;
  let lost = false;
  let width = canvas.width;
  let height = canvas.height;
  let atmosphereOf = (doc) => doc.atmosphere ?? {
    clear: [
      0,
      0,
      0,
    ],
  };
  let atmosphere = atmosphereOf(scene);
  let itemsOf = () => [
    ...scene.layers.map((layer) => ({
      kind: 'plate',
      id: layer.id,
      depth: layer.depth,
      layer,
    })),
    ...actors.map((actor) => ({
      kind: 'actor',
      id: actor.id,
      depth: scene.actors.find((item) => item.id === actor.id).depth,
      actor,
    })),
    ...(atmosphere.fog ?? []).map((fog) => ({
      kind: 'fog',
      id: fog.id,
      depth: fog.depth,
      fog,
    })),
    ...(atmosphere.dust ?? []).map((dust) => ({
      kind: 'dust',
      id: dust.id,
      depth: dust.depth,
      dust,
    })),
  ].sort((a, b) => b.depth - a.depth);
  let items = itemsOf();

  function upload(image) {
    let texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  function freeMask() {
    if (!mask) return;
    gl.deleteTexture(mask.texture);
    gl.deleteFramebuffer(mask.framebuffer);
    mask = null;
  }

  /** One mask buffer for every hosted avatar's clip layers, the size of the drawing buffer. */
  function buildMask() {
    freeMask();
    if (!actors.length) return;
    let texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    let framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    mask = {
      texture,
      framebuffer,
    };
  }

  function build() {
    programs = {
      plate: link(gl, QUAD_VERTEX, PLATE_FRAGMENT),
      fog: link(gl, QUAD_VERTEX, FOG_FRAGMENT),
      dust: link(gl, DUST_VERTEX, DUST_FRAGMENT),
    };
    let buffer = gl.createBuffer();
    quad = {
      vao: gl.createVertexArray(),
      buffer,
    };
    gl.bindVertexArray(quad.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    textures = new Map([...images].map(([id, image]) => [id, upload(image)]));
    buildMask();
  }

  function release() {
    if (!programs) return;
    for (let program of Object.values(programs)) gl.deleteProgram(program.made);
    gl.deleteBuffer(quad.buffer);
    gl.deleteVertexArray(quad.vao);
    for (let texture of textures.values()) gl.deleteTexture(texture);
    textures.clear();
    freeMask();
    programs = null;
  }

  let onLost = (event) => {
    event.preventDefault();
    lost = true;
  };
  let onRestored = () => {
    // The handles of the lost context are gone with it; the decoded images are uploaded again.
    lost = false;
    mask = null;
    textures = new Map();
    build();
  };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);
  build();

  let plateHaze = (layer) => {
    let haze = atmosphere.haze;
    return haze && layer.haze !== false ? Math.min(haze.max, layer.depth * haze.perDepth) : 0;
  };

  /**
   * @param {any} item
   * @param {'desktop' | 'portrait'} name
   * @param {import('./timeline.js').SceneState} state
   * @param {ReturnType<typeof stageFit>} fit
   * @param {number} nowMs
   */
  function drawItem(item, name, state, fit, nowMs) {
    let stage = scene.compositions[name].stage;
    let camera = state.camera;
    let toBuffer = (rect) => [
      fit.x + rect.x * fit.scale,
      fit.y + rect.y * fit.scale,
      rect.width * fit.scale,
      rect.height * fit.scale,
    ];
    if (item.kind === 'plate') {
      let opacity = state.layers[item.id]?.opacity ?? 1;
      if (opacity <= 0) return;
      let { plate } = programs;
      gl.useProgram(plate.made);
      gl.uniform4f(plate.uniforms.u_rect, ...toBuffer(layerRect(scene, name, item.layer, state)));
      gl.uniform2f(plate.uniforms.u_resolution, width, height);
      gl.uniform3f(plate.uniforms.u_haze, ...(atmosphere.haze?.colour ?? [0, 0, 0]));
      gl.uniform1f(plate.uniforms.u_hazeAmount, plateHaze(item.layer));
      gl.uniform1f(plate.uniforms.u_opacity, opacity);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, textures.get(item.layer.asset));
      gl.uniform1i(plate.uniforms.u_plate, 0);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(quad.vao);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    } else if (item.kind === 'actor') {
      let actor = scene.actors.find((entry) => entry.id === item.id);
      let [left, top, , tall] = toBuffer(actorRect(scene, name, actor, item.actor.canvas, state));
      let scale = tall / item.actor.canvas.height;
      item.actor.live.setView({
        x: -left / scale,
        y: -top / scale,
        width: width / scale,
        height: height / scale,
      });
      item.actor.live.drawFrame(nowMs);
    } else if (item.kind === 'fog') {
      let { fog } = programs;
      gl.useProgram(fog.made);
      gl.uniform4f(fog.uniforms.u_rect, 0, 0, width, height);
      gl.uniform2f(fog.uniforms.u_resolution, width, height);
      gl.uniform2f(fog.uniforms.u_shift, (-camera.x * camera.focusDepth) / item.depth / stage.width, 0);
      gl.uniform1f(fog.uniforms.u_time, state.fogSeconds);
      gl.uniform1f(fog.uniforms.u_drift, item.fog.drift ?? 0.04);
      gl.uniform3f(fog.uniforms.u_colour, ...item.fog.colour);
      gl.uniform3f(fog.uniforms.u_band, ...item.fog.band);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(quad.vao);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    } else if (state.dustSeconds !== null) {
      let { dust } = programs;
      let k = item.depth / (item.depth - camera.z);
      let shift = camera.focusDepth / (item.depth - camera.z);
      gl.useProgram(dust.made);
      gl.uniform2f(dust.uniforms.u_resolution, width, height);
      gl.uniform3f(dust.uniforms.u_fit, fit.scale, fit.x, fit.y);
      gl.uniform2f(dust.uniforms.u_stage, stage.width, stage.height);
      gl.uniform2f(dust.uniforms.u_shift, camera.x * shift, camera.y * shift);
      gl.uniform1f(dust.uniforms.u_k, k);
      gl.uniform2f(dust.uniforms.u_size, ...item.dust.size);
      gl.uniform2f(dust.uniforms.u_drift, ...item.dust.drift);
      gl.uniform1f(dust.uniforms.u_time, state.dustSeconds);
      gl.uniform3f(dust.uniforms.u_colour, ...item.dust.colour);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(quad.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, item.dust.count);
    }
  }

  return {
    /** Ids of the items in draw order, far to near. */
    get order() {
      return items.map((item) => item.id);
    },
    /** The mask buffer the hosted avatars share (pass as their `mask`); null without actors or while lost. */
    mask: () => mask,
    /** Whether the context is lost and not restored yet. */
    lost: () => lost,
    /**
     * Sets the drawing-buffer size; the canvas, the shared mask buffer and the hosted avatars follow it.
     *
     * @param {number} nextWidth
     * @param {number} nextHeight
     */
    resize(nextWidth, nextHeight) {
      if (nextWidth === width && nextHeight === height) return;
      width = nextWidth;
      height = nextHeight;
      canvas.width = width;
      canvas.height = height;
      if (!lost && programs) buildMask();
      for (let actor of actors) actor.live.setBufferSize(width, height);
    },
    /**
     * Draws a composition in a state (see stateAt; the camera may carry pointer sway). `nowMs` is the wall clock the
     * hosted avatars live by.
     *
     * @param {import('./timeline.js').SceneState} state
     * @param {'desktop' | 'portrait'} name
     * @param {number} nowMs
     */
    draw(state, name, nowMs) {
      if (lost || !programs) return;
      let fit = stageFit(scene.compositions[name].stage, width, height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, width, height);
      gl.disable(gl.SCISSOR_TEST);
      gl.clearColor(...atmosphere.clear, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      for (let item of items) drawItem(item, name, state, fit, nowMs);
      gl.bindVertexArray(null);
    },
    /**
     * Draws another version of the scene from the next frame on: the plate images by asset id (an image object kept
     * from before keeps its texture) and the hosted actors, those kept from before included.
     *
     * @param {import('./format.js').SceneDocument} nextScene
     * @param {Map<string, TexImageSource & { width: number, height: number }>} nextImages
     * @param {HostedActor[]} nextActors
     */
    setScene(nextScene, nextImages, nextActors) {
      scene = nextScene;
      actors = nextActors;
      atmosphere = atmosphereOf(scene);
      items = itemsOf();
      if (!lost && programs) {
        for (let [id, texture] of textures) {
          if (nextImages.get(id) === images.get(id)) continue;
          gl.deleteTexture(texture);
          textures.delete(id);
        }
        for (let [id, image] of nextImages) if (!textures.has(id)) textures.set(id, upload(image));
        if (Boolean(mask) !== Boolean(actors.length)) buildMask();
      }
      images = nextImages;
      for (let actor of actors) actor.live.setBufferSize(width, height);
    },
    /** The plate textures' sizes, and an estimate of their memory: RGBA level 0 plus a third for the mipmaps. */
    textures() {
      let list = [...images].map(([id, image]) => ({
        id,
        width: image.width,
        height: image.height,
      }));
      return {
        list,
        bytes: list.reduce((sum, image) => sum + image.width * image.height * 4 * (4 / 3), 0),
      };
    },
    dispose() {
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      if (!lost) release();
      programs = null;
      lost = true;
    },
  };
}
