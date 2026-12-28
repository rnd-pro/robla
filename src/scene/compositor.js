// The shared scene compositor: one WebGL2 context draws a scene's plates, fog sheets, dust and hosted avatars far to
// near, as flat cards in painter's order. Avatars are the engine's own (createSkeletalAvatar with `gl` and `mask`),
// drawn at their place in the order, so a page has one context, one renderer and one frame loop. Pure GL and
// geometry: no timers, fetches or DOM beyond the canvas of the context; the player owns the clock and the loading.
// With a focus in the state (see focus.js), plates, avatars and dust are drawn blurred by their distance from it.
import { PICK_ALPHA, blurOf, createLayerTarget, pickItem } from './focus.js';
import { actorRect, layerPlace, layerRect, pivotPoint, stageFit } from './geometry.js';
import { drawFlash, drawGrade, drawStreaks } from './effects-draw.js';
import { drawFlames, FLAME_FRAGMENT } from './flame.js';
import { CRYSTAL_FRAGMENT, drawCrystal } from './crystal.js';
import {
  DUST_FRAGMENT,
  DUST_VERTEX,
  FLASH_FRAGMENT,
  FOG_FRAGMENT,
  GRADE_FRAGMENT,
  PARTICLE_FRAGMENT,
  PARTICLE_VERTEX,
  PLATE_FRAGMENT,
  PLATE_VERTEX,
  QUAD_VERTEX,
  link,
} from './shaders.js';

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
  let layerTarget = createLayerTarget(gl);
  /** The framebuffer hosted avatars draw into now: the layer target while one is blurred, otherwise the canvas. */
  let drawingInto = null;
  /** The last frame drawn, which `pick` reads. */
  let drawn = null;
  /** Plate alpha grids for picking, by image. */
  let grids = new WeakMap();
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
    ...(atmosphere.particles ?? []).map((particle) => ({
      kind: 'particles',
      id: particle.id,
      depth: particle.depth,
      particle,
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
      plate: link(gl, PLATE_VERTEX, PLATE_FRAGMENT),
      flame: link(gl, PLATE_VERTEX, FLAME_FRAGMENT),
      fog: link(gl, QUAD_VERTEX, FOG_FRAGMENT),
      dust: link(gl, DUST_VERTEX, DUST_FRAGMENT),
      particles: link(gl, PARTICLE_VERTEX, PARTICLE_FRAGMENT),
      grade: link(gl, QUAD_VERTEX, GRADE_FRAGMENT),
      flash: link(gl, QUAD_VERTEX, FLASH_FRAGMENT),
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
    layerTarget.reset();
    programs = null;
  }

  let onLost = (event) => {
    event.preventDefault();
    lost = true;
    drawn = null;
  };
  let onRestored = () => {
    // The handles of the lost context are gone with it; the decoded images are uploaded again.
    lost = false;
    mask = null;
    layerTarget.reset();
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
   * Draws a premultiplied texture into a buffer rectangle with the plate program.
   *
   * @param {WebGLTexture} texture
   * @param {number[]} rect x, y, width, height in buffer pixels
   * @param {number[]} uv the texture coordinates of the rectangle: origin and size
   * @param {{ blur: number, haze: number, opacity: number }} look `blur` in buffer pixels
   * @param {{ pivot: number[], rotation: number } | null} [turn] the turn around `pivot` (buffer pixels), none by default
   */
  function drawPlate(texture, rect, uv, { blur, haze, opacity }, turn = null) {
    let { plate } = programs;
    gl.useProgram(plate.made);
    gl.uniform4f(plate.uniforms.u_rect, ...rect);
    gl.uniform4f(plate.uniforms.u_uv, ...uv);
    gl.uniform2f(plate.uniforms.u_resolution, width, height);
    gl.uniform2f(plate.uniforms.u_pivot, ...(turn?.pivot ?? [0, 0]));
    gl.uniform2f(plate.uniforms.u_turn, Math.cos(turn?.rotation ?? 0), Math.sin(turn?.rotation ?? 0));
    gl.uniform3f(plate.uniforms.u_haze, ...(atmosphere.haze?.colour ?? [0, 0, 0]));
    gl.uniform1f(plate.uniforms.u_hazeAmount, haze);
    gl.uniform1f(plate.uniforms.u_opacity, opacity);
    gl.uniform1f(plate.uniforms.u_blur, blur);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(plate.uniforms.u_plate, 0);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(quad.vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** Points a hosted avatar's view at its place on the stage for a state. */
  function placeActor(item, name, state, fit) {
    let actor = scene.actors.find((entry) => entry.id === item.id);
    let rect = actorRect(scene, name, actor, item.actor.canvas, state);
    let left = fit.x + rect.x * fit.scale;
    let top = fit.y + rect.y * fit.scale;
    let scale = (rect.height * fit.scale) / item.actor.canvas.height;
    item.actor.live.setView({
      x: -left / scale,
      y: -top / scale,
      width: width / scale,
      height: height / scale,
    });
  }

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
    let blur = blurOf(state.focus, item.depth, camera.z) * fit.scale;
    if (item.kind === 'plate') {
      let opacity = state.layers[item.id]?.opacity ?? 1;
      if (opacity <= 0) return;
      // A blurred plate spreads past its rectangle: the quad grows by the blur, its texture coordinates with it.
      let [x, y, w, h] = toBuffer(layerRect(scene, name, item.layer, state, fit));
      let pad = blur >= 0.5 ? Math.ceil(blur) : 0;
      let rotation = state.layers[item.id]?.rotation ?? 0;
      let turn = rotation ? { pivot: pivotPoint({ x, y, width: w, height: h }, item.layer.swing?.pivot), rotation } : null;
      let view = {
        width,
        height,
        turn,
        opacity,
        blur,
        haze: plateHaze(item.layer),
        colour: atmosphere.haze?.colour,
        seconds: state.practicalSeconds ?? state.timeMs / 1000,
      };
      let uv = [-pad / w, -pad / h, 1 + (2 * pad) / w, 1 + (2 * pad) / h];
      drawPlate(textures.get(item.layer.asset), [x - pad, y - pad, w + 2 * pad, h + 2 * pad], uv, view, turn);
      let { crystal, flames } = item.layer;
      if (crystal?.intensity) {
        programs.crystal ??= link(gl, PLATE_VERTEX, CRYSTAL_FRAGMENT);
        drawCrystal(gl, programs.crystal, crystal, [x, y, w, h], view, state.layers[item.id]?.reveal ?? 0);
      }
      if (flames?.length) drawFlames(gl, programs.flame, item.layer, [x, y, w, h], view);
    } else if (item.kind === 'actor') {
      placeActor(item, name, state, fit);
      if (blur < 0.5) {
        item.actor.live.drawFrame(nowMs);
        return;
      }
      // Blurred as one image: drawn into the layer target, then onto the canvas through the plates' blur.
      drawingInto = layerTarget.begin(width, height);
      item.actor.live.drawFrame(nowMs);
      drawingInto = null;
      drawPlate(layerTarget.end(), [0, 0, width, height], [0, 1, 1, -1], {
        blur,
        haze: 0,
        opacity: 1,
      });
    } else if (item.kind === 'fog') {
      let { fog } = programs;
      gl.useProgram(fog.made);
      gl.uniform4f(fog.uniforms.u_rect, 0, 0, width, height);
      gl.uniform2f(fog.uniforms.u_resolution, width, height);
      gl.uniform2f(fog.uniforms.u_shift, (-camera.x * camera.focusDepth) / item.depth / stage.width + (state.fogSway?.[item.id] ?? 0), 0);
      gl.uniform1f(fog.uniforms.u_time, state.fogSeconds);
      gl.uniform1f(fog.uniforms.u_drift, item.fog.drift ?? 0.04);
      gl.uniform3f(fog.uniforms.u_colour, ...item.fog.colour);
      gl.uniform3f(fog.uniforms.u_band, ...item.fog.band);
      gl.uniform1f(fog.uniforms.u_gain, item.fog.intensity ?? 1);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(quad.vao);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    } else if (item.kind === 'dust' && state.dustSeconds !== null) {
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
      gl.uniform1f(dust.uniforms.u_blur, blur / fit.scale);
      gl.uniform3f(dust.uniforms.u_colour, ...item.dust.colour);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(quad.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, item.dust.count);
    } else if (item.kind === 'particles') {
      drawStreaks(gl, programs, quad.vao, {
        particle: item.particle,
        scene,
        state,
        stage,
        fit,
        width,
        height,
        blur,
      });
    }
  }

  return {
    /** Ids of the items in draw order, far to near. */
    get order() {
      return items.map((item) => item.id);
    },
    /** The mask buffer the hosted avatars share (pass as their `mask`); null without actors or while lost. */
    mask: () => mask,
    /** The framebuffer the hosted avatars draw into now (pass as their `target`): null for the canvas. */
    target: () => drawingInto,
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
      if (state.grade) {
        drawGrade(gl, programs, quad.vao, state.grade, width, height);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      }
      if (state.lightning > 0) {
        drawFlash(gl, programs, quad.vao, state.lightning, width, height);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      }
      gl.bindVertexArray(null);
      drawn = {
        scene,
        state,
        name,
        nowMs,
        fit,
        width,
        height,
      };
    },
    /**
     * Where a layer is drawn in the last frame (see layerPlace in geometry.js), in drawing-buffer pixels; null while
     * the context is lost, before the first frame, or for an unknown id.
     *
     * @param {string} id
     */
    place(id) {
      if (lost || !drawn) return null;
      return layerPlace(drawn, id);
    },
    /**
     * What the last frame drew at a drawing-buffer pixel, near to far (see pickItem): a plate where it is not clear,
     * or an actor where its avatar draws.
     *
     * @param {number} x
     * @param {number} y
     */
    pick(x, y) {
      if (lost || !programs || !drawn) return null;
      let { state, name, nowMs, fit } = drawn;
      return pickItem({
        ...drawn,
        scene,
        items,
        images,
        grids,
        point: {
          x: (x - fit.x) / fit.scale,
          y: (y - fit.y) / fit.scale,
        },
        actorAt: (item) => {
          placeActor(item, name, state, fit);
          drawingInto = layerTarget.begin(width, height);
          item.actor.live.drawFrame(nowMs);
          drawingInto = null;
          return layerTarget.alphaAt(x, y) >= PICK_ALPHA;
        },
      });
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
