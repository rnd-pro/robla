// The scene compositor's GLSL programs: plates (blurred by depth of field, see focus.js), fog sheets and dust.
import { BLUR_GLSL } from './focus.js';

export const QUAD_VERTEX = `#version 300 es
layout(location = 0) in vec2 a_unit;
uniform vec4 u_rect;
uniform vec4 u_uv;
uniform vec2 u_resolution;
out vec2 v_uv;
void main() {
  v_uv = u_uv.xy + a_unit * u_uv.zw;
  vec2 pixel = u_rect.xy + a_unit * u_rect.zw;
  gl_Position = vec4(pixel / u_resolution * 2.0 - 1.0, 0.0, 1.0) * vec4(1.0, -1.0, 1.0, 1.0);
}`;

// A plate turns around its pivot (buffer pixels) by the angle whose cosine and sine are u_turn; sine 0 skips the turn, so
// an unturned plate draws the pixels of QUAD_VERTEX.
export const PLATE_VERTEX = `#version 300 es
layout(location = 0) in vec2 a_unit;
uniform vec4 u_rect;
uniform vec4 u_uv;
uniform vec2 u_resolution;
uniform vec2 u_pivot;
uniform vec2 u_turn;
out vec2 v_uv;
void main() {
  v_uv = u_uv.xy + a_unit * u_uv.zw;
  vec2 pixel = u_rect.xy + a_unit * u_rect.zw;
  if (u_turn.y != 0.0) {
    vec2 d = pixel - u_pivot;
    pixel = u_pivot + vec2(u_turn.x * d.x - u_turn.y * d.y, u_turn.y * d.x + u_turn.x * d.y);
  }
  gl_Position = vec4(pixel / u_resolution * 2.0 - 1.0, 0.0, 1.0) * vec4(1.0, -1.0, 1.0, 1.0);
}`;

export const PLATE_FRAGMENT = `#version 300 es
precision mediump float;
uniform sampler2D u_plate;
uniform vec3 u_haze;
uniform float u_hazeAmount;
uniform float u_opacity;
in vec2 v_uv;
out vec4 o;
${BLUR_GLSL}
void main() {
  vec4 colour = blurred(u_plate, v_uv);
  o = vec4(mix(colour.rgb, u_haze * colour.a, u_hazeAmount), colour.a) * u_opacity;
}`;

export const FOG_FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 u_resolution;
uniform vec2 u_shift;
uniform float u_time;
uniform float u_drift;
uniform vec3 u_colour;
uniform vec3 u_band;
uniform float u_gain;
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
  float a = clamp(band * (0.55 + 0.9 * n) * u_band.z * u_gain, 0.0, 1.0);
  o = vec4(u_colour * a, a);
}`;

// Dust: one instanced draw of soft motes, seeded per instance, drifting over the stage and projected at its depth.
export const DUST_VERTEX = `#version 300 es
layout(location = 0) in vec2 a_unit;
uniform vec2 u_resolution;
uniform vec3 u_fit;
uniform vec2 u_stage;
uniform vec2 u_shift;
uniform float u_k;
uniform vec2 u_size;
uniform vec2 u_drift;
uniform float u_time;
uniform float u_blur;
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
  float sharp = mix(u_size.x, u_size.y, hash(i * 3.7 + 2.9)) * u_k;
  float size = sharp + 2.0 * u_blur;
  vec2 pixel = u_fit.yz + (at + (a_unit - 0.5) * size) * u_fit.x;
  v_unit = a_unit;
  v_alpha = (0.35 + 0.65 * hash(i * 5.3 + 0.1)) * sharp / size;
  gl_Position = vec4(pixel / u_resolution * 2.0 - 1.0, 0.0, 1.0) * vec4(1.0, -1.0, 1.0, 1.0);
}`;

export const DUST_FRAGMENT = `#version 300 es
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

/**
 * Compiles and links a program, with its active uniforms' locations by name.
 *
 * @param {WebGL2RenderingContext} gl
 * @param {string} vertex
 * @param {string} fragment
 */
export function link(gl, vertex, fragment) {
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

// Particles: one instanced draw of streaks. Each instance falls through the 1.5 stage field, its x wrapped at the
// wind's angle, and is drawn as a soft quad along its motion, projected at the emitter's depth as the dust is.
export const PARTICLE_VERTEX = `#version 300 es
layout(location = 0) in vec2 a_unit;
uniform vec2 u_resolution;
uniform vec3 u_fit;
uniform vec2 u_stage;
uniform vec2 u_shift;
uniform float u_k;
uniform float u_time;
uniform float u_loopSeconds;
uniform float u_angle;
uniform vec2 u_speed;
uniform vec2 u_length;
uniform vec2 u_thickness;
uniform float u_seed;
uniform float u_blur;
uniform float u_opacity;
out vec2 v_unit;
out float v_alpha;
float hash(float n) {
  return fract(sin(n) * 43758.5453);
}
void main() {
  float i = float(gl_InstanceID) + u_seed * 0.731;
  vec2 field = u_stage * 1.5;
  float x0 = hash(i * 1.17 + 0.3) * field.x;
  float y0 = hash(i * 2.41 + 1.7) * field.y;
  float speed = mix(u_speed.x, u_speed.y, hash(i * 3.7 + 2.3));
  if (u_loopSeconds > 0.0) {
    float fields = max(1.0, floor(speed * u_loopSeconds / 1.5 + 0.5));
    speed = fields * 1.5 / u_loopSeconds;
  }
  float length = mix(u_length.x, u_length.y, hash(i * 5.1 + 3.3));
  float thickness = mix(u_thickness.x, u_thickness.y, hash(i * 6.3 + 4.1));
  float alpha = u_opacity * (0.7 + 0.3 * hash(i * 7.9 + 5.7));
  float fall = mod(y0 + speed * u_stage.y * u_time, field.y);
  vec2 stage = vec2(-0.25 * u_stage.x + mod(x0 + tan(u_angle) * fall, field.x), -0.25 * u_stage.y + fall);
  vec2 centre = u_stage * 0.5;
  vec2 at = centre + (stage - centre) * u_k - u_shift;
  vec2 pixel = u_fit.yz + at * u_fit.x;
  float thick = thickness * u_k * u_fit.x;
  float across = max(thick, 1.0);
  alpha *= thick / across;
  float size = across + 2.0 * u_blur;
  alpha *= across / size;
  float along = length * u_k * u_fit.x + 2.0 * u_blur;
  vec2 dir = vec2(sin(u_angle), cos(u_angle));
  vec2 side = vec2(cos(u_angle), -sin(u_angle));
  vec2 corner = side * (a_unit.x - 0.5) * size + dir * (a_unit.y - 0.5) * along;
  v_unit = a_unit;
  v_alpha = alpha;
  gl_Position = vec4((pixel + corner) / u_resolution * 2.0 - 1.0, 0.0, 1.0) * vec4(1.0, -1.0, 1.0, 1.0);
}`;

export const PARTICLE_FRAGMENT = `#version 300 es
precision mediump float;
uniform vec3 u_colour;
in vec2 v_unit;
in float v_alpha;
out vec4 o;
void main() {
  float edge = (1.0 - smoothstep(0.3, 1.0, abs(v_unit.x - 0.5) * 2.0)) * (1.0 - smoothstep(0.8, 1.0, abs(v_unit.y - 0.5) * 2.0));
  float a = edge * v_alpha;
  o = vec4(u_colour * a, a);
}`;

// The colour grade multiplies the stage; lightning adds white. Both are full-stage passes over the QUAD_VERTEX rect.
export const GRADE_FRAGMENT = `#version 300 es
precision mediump float;
uniform vec3 u_colour;
out vec4 o;
void main() {
  o = vec4(u_colour, 1.0);
}`;

export const FLASH_FRAGMENT = `#version 300 es
precision mediump float;
uniform float u_flash;
out vec4 o;
void main() {
  o = vec4(vec3(u_flash), 0.0);
}`;
