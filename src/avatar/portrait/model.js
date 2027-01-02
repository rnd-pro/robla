import { edgeProfile, fitNeck } from './joint.js';
import { surfaceFragment, surfaceVertex } from './surface.js';

function programFor(gl, vertex, fragment) {
  let program = gl.createProgram();
  /** @type {[number, string][]} */
  let shaders = [
    [
      gl.VERTEX_SHADER,
      vertex,
    ],
    [
      gl.FRAGMENT_SHADER,
      fragment,
    ],
  ];
  for (let [
    type,
    source,
  ] of shaders) {
    let shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  return program;
}

const SIZE = 129;
const SIDE = SIZE - 1;
const FIELDS = 20;
// Back to front. Each piece has its own alpha and its own instance of the pose grid.
const parts = [
  [
    'torso',
    'Shoulders',
  ],
  [
    'face',
    'Head & ears',
  ],
  [
    'hair',
    'Hair',
  ],
  [
    'tendrils',
    'Loose hair',
  ],
];
const pages = [
  'views',
  'front',
  'left',
  'right',
];

let topology = () => {
  let indices = new Uint16Array(SIDE * SIDE * 6);
  let cursor = 0;
  for (let y = 0; y < SIDE; y++) {
    for (let x = 0; x < SIDE; x++) {
      let i = y * SIZE + x;
      indices[cursor++] = i;
      indices[cursor++] = i + SIZE;
      indices[cursor++] = i + 1;
      indices[cursor++] = i + 1;
      indices[cursor++] = i + SIZE;
      indices[cursor++] = i + SIZE + 1;
    }
  }
  return indices;
};

/**
 * @param {HTMLCanvasElement} canvas
 * @param {string} directory
 * @param {AbortSignal} signal
 */
export async function loadPortraitModel(canvas, directory, signal) {
  let gl = canvas.getContext('webgl2', {
    preserveDrawingBuffer: true,
    antialias: false,
  });
  if (!gl) throw Error('The interactive portrait needs WebGL 2.');
  let program = programFor(gl, surfaceVertex, surfaceFragment);
  let buffer = gl.createBuffer();
  let textures = [];
  let locations = new Map();
  let loc = name => {
    if (!locations.has(name)) locations.set(name, gl.getUniformLocation(program, name));
    return locations.get(name);
  };
  let dispose = () => {
    for (let texture of textures.splice(0)) gl.deleteTexture(texture);
    gl.deleteBuffer(buffer);
    gl.deleteProgram(program);
  };
  let read = async file => {
    let result = await fetch(directory + file, {
      signal,
    });
    if (!result.ok) throw Error('Portrait ' + file + ' HTTP ' + result.status);
    return result;
  };
  let bind = (name, type, filter) => {
    let texture = gl.createTexture();
    let unit = textures.length;
    textures.push(texture);
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(type, texture);
    gl.texParameteri(type, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(type, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(type, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(type, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(loc(name), unit);
  };

  let layers = parts.map(([
    id,
    label,
  ]) => ({
    id,
    label,
    visible: true,
  }));
  let resolution;
  let neck, joint;
  let uploadLayers = async blobs => {
    let type = gl.TEXTURE_2D_ARRAY;
    bind('artwork', type, gl.LINEAR);
    for (let [
      i,
      layer,
    ] of layers.entries()) {
      let bitmap = await createImageBitmap(blobs[i], {
        premultiplyAlpha: 'premultiply',
      });
      try {
        signal.throwIfAborted();
        resolution ??= bitmap.width;
        if (resolution !== bitmap.width || resolution !== bitmap.height) {
          throw Error('Inconsistent canvas for ' + layer.id);
        }
        if (layer.id === 'torso') neck = edgeProfile(bitmap, false);
        if (layer.id === 'face') joint = fitNeck(neck, edgeProfile(bitmap, true));
        if (i === 0) {
          let levels = 1 + Math.floor(Math.log2(resolution));
          gl.texStorage3D(type, levels, gl.RGBA8, resolution, resolution, layers.length);
        }
        gl.texSubImage3D(type, 0, 0, 0, i, resolution, resolution, 1, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
        if (gl.getError() !== gl.NO_ERROR) throw Error('Cannot load portrait layer ' + layer.id);
      } finally {
        bitmap.close();
      }
    }
    gl.texParameteri(type, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.generateMipmap(type);
  };

  let index = topology();
  let lines, direction;
  try {
    let manifest = await read('portrait.json').then(file => file.json());
    if (manifest.version !== 1 || !Array.isArray(manifest.layers)
      || ![
        3,
        4,
      ].includes(manifest.layers.length)
      || manifest.layers.some((id, index) => id !== parts[index][0])) {
      throw Error('Expected torso, face, hair and optional loose strands.');
    }
    layers.length = manifest.layers.length;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    let detail = matchMedia('(min-width: 900px) and (pointer: fine)').matches;
    let binary = file => read(file).then(response =>
      new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    let [
      shots,
      track,
      data,
      contact,
      gaze,
      expressions,
      seams,
      artwork,
      ...bitmaps
    ] = await Promise.all([
      read('direction.json').then(file => file.json()),
      read('speech.json').then(file => file.json()),
      binary('surface.bin'),
      binary('contact.bin'),
      binary('gaze.bin'),
      binary('expressions.bin'),
      read('seams.bin').then(file => file.arrayBuffer()),
      Promise.all(layers.map(({
        id,
      }) =>
        read(id + '.png').then(file => file.blob()))),
      ...pages.map(name => {
        let label = detail && name !== 'front' ? '-detail' : '';
        return read(name + label + '.webp?layout=2').then(file => file.blob());
      }),
    ]);
    lines = track;
    direction = shots;
    if (data.byteLength !== SIZE * SIZE * FIELDS * 8) throw Error('Incomplete portrait surface.');
    bind('field', gl.TEXTURE_2D_ARRAY, gl.NEAREST);
    gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA16F, SIZE, SIZE, FIELDS, 0, gl.RGBA,
      gl.HALF_FLOAT, new Uint16Array(data));
    let transport = (name, bytes, width, height, depth) => {
      if (bytes.byteLength !== width * height * depth * 4) throw Error('Incomplete ' + name + ' field.');
      bind(name, gl.TEXTURE_2D_ARRAY, gl.LINEAR);
      gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, width, height, depth, 0, gl.RGBA,
        gl.UNSIGNED_BYTE, new Uint8Array(bytes));
      if (gl.getError() !== gl.NO_ERROR) throw Error('Cannot load ' + name + ' field.');
    };
    transport('contact', contact, 96, 96, 105);
    transport('gaze', gaze, 160, 80, 33);
    transport('poses', expressions, SIZE, SIZE, 15);
    if (seams.byteLength !== SIZE * SIZE * 4) throw Error('Incomplete portrait attachments.');
    bind('seams', gl.TEXTURE_2D, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, SIZE, SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE,
      new Uint8Array(seams));
    await uploadLayers(artwork);
    for (let [
      i,
      page,
    ] of pages.entries()) {
      let image = await createImageBitmap(bitmaps[i]);
      try {
        signal.throwIfAborted();
        // A full-frame sheet from the earlier layout would displace the eyes and mouth.
        let [
          width,
          height,
        ] = page === 'views'
          ? (detail ? [
            4096,
            4096,
          ] : [
            2560,
            2560,
          ])
          : (detail || page === 'front' ? [
            4096,
            3456,
          ] : [
            2816,
            2368,
          ]);
        if (image.width !== width || image.height !== height) {
          throw Error('Unexpected portrait atlas layout for ' + page);
        }
        bind(page, gl.TEXTURE_2D, gl.LINEAR);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
        if (gl.getError() !== gl.NO_ERROR) throw Error('Portrait texture unavailable for ' + page);
      } finally {
        image.close();
      }
    }
  } catch (error) {
    dispose();
    throw error;
  }

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  let enabled = new Int32Array(parts.length);
  let neutral = new Float32Array(4);
  let draw = (state, view = 0, framing = null, expressions = neutral) => {
    let {
      yaw,
      pitch,
      roll,
      open,
      form,
      x,
      y,
      blink,
      right,
      brow,
      asymmetry,
      lag,
      smile,
    } = state;
    let side = framing ? canvas.height : Math.min(canvas.height, Math.round(canvas.width * 1.52));
    gl.viewport(Math.round((canvas.width - side) / 2), canvas.height - side, side, side);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(loc('framing'), framing?.scale ?? 1, framing?.top ?? 0);
    gl.uniform4f(loc('joint'), joint.anchor, joint.lift, joint.left, joint.right);
    // Bound the soft shoulder edge by the visible window, in portrait coordinates.
    let width = framing ? canvas.width / (2 * side * framing.scale) : 0;
    let bottom = framing ? (framing.bottom - framing.top) / framing.scale : 0;
    gl.uniform2f(loc('bust'), Math.min(.325, width), Math.min(.99, bottom));
    gl.uniform2f(loc('cell'), Math.min(3, Math.floor(yaw / .12 + 2)),
      Math.min(1, Math.floor(pitch / .14 + 1)));
    gl.uniform3f(loc('rotation'), yaw, pitch, roll);
    gl.uniform4f(loc('sight'), x, y, blink * 7, right * 7);
    gl.uniform4f(loc('lips'), open, form, 0, 0);
    gl.uniform4f(loc('muscles'), brow, asymmetry, lag, smile);
    gl.uniform4fv(loc('accents'), expressions);
    gl.uniform1f(loc('breath'), state.breath);
    gl.uniform1i(loc('debugLayer'), view);
    for (let key of state.channels) {
      gl.uniform3f(loc(key), state[key + 0], state[key + 1], state[key + 2]);
    }
    for (let i = 0; i < layers.length; i++) enabled[i] = Number(layers[i].visible);
    gl.uniform4iv(loc('enabled'), enabled);
    gl.drawElementsInstanced(gl.TRIANGLES, index.length, gl.UNSIGNED_SHORT, 0, layers.length);
  };
  return {
    layers,
    resolution,
    joint,
    lines,
    direction,
    draw,
    dispose,
  };
}
