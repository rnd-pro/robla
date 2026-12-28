// A small second pass bounded by the prop. The plate stays on texture unit zero.
// Read its alpha and specular highlights so the moving light sits behind the original glass.
export const CRYSTAL_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_plate;
uniform vec4 u_region;
uniform vec2 u_sun;
uniform float u_time;
uniform float u_soft;
uniform float u_opacity;
uniform float u_reveal;
uniform float u_hazeAmount;
out vec4 o;

float hash(vec2 p) {
  vec3 q = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1,0)), u.x),
             mix(hash(i + vec2(0,1)), hash(i + 1.0), u.x), u.y);
}

float cloud(vec2 p) {
  const mat2 m = mat2(1.61, 1.23, -1.23, 1.61);
  float a = 0.0;
  float gain = 0.52;
  for (int i = 0; i < 4; ++i) {
    a += gain * noise(p);
    p = m * p + vec2(2.9, 7.1);
    gain *= 0.5;
  }
  return a;
}

mat2 turn(float a) {
  return mat2(cos(a), sin(a), -sin(a), cos(a));
}

// Slow dust paths in two different focal planes. Each speck blooms before it goes dark.
float dust(vec2 p, float t, float density, float scale) {
  vec2 cell = floor(p);
  float id = hash(cell);
  vec2 offset = vec2(hash(cell + 3.5), hash(cell - 6.7));
  vec2 d = fract(p) - (0.19 + 0.62 * offset);
  float size = (0.017 + 0.068 * id * id) * scale;
  float pulse = 0.5 + 0.5 * sin(id * 62.0 + (1.45 + offset.y * 1.9) * t);
  float q = dot(d, d) / (size * size);
  float glint = exp(-q) + 0.26 * exp(-q * 0.105);
  return smoothstep(1.0 - density, 1.02 - density, id) * glint * (0.12 + pulse * pulse);
}

// Orthographic illumination of a miniature moon. Its terrain holds still as mist turns around it.
vec3 moon(vec3 sky, vec2 p, float amount) {
  float radius = 0.34;
  vec2 xy = (p - vec2(0.0, -0.05 + 0.18 * (1.0 - amount))) / radius;
  float d = length(xy);
  float z = sqrt(max(0.0, 1.0 - d*d));
  float light = (xy.x * 0.966 - xy.y * 0.259) * u_sun.x - z * u_sun.y;
  float soft = 0.03 + 2.0 * u_soft;
  float lit = smoothstep(-0.08 - soft, 0.08 + soft, light);
  float rock = cloud((xy * (1.33 - 0.42 * z) + 0.24 * z) * 4.4);
  float mares = 0.33 * smoothstep(0.46, 0.7, rock);
  float grain = noise(29.0 * xy + 7.0 * z);
  vec3 pearl = vec3(1.08, 0.93, 0.72) * (0.82 + 0.19 * sqrt(max(light, 0.0)) - mares + 0.09 * grain);
  vec3 shade = vec3(0.16, 0.115, 0.27) + vec3(0.18, 0.15, 0.24) * rock;
  vec3 surface = mix(shade, pearl, lit);
  surface += vec3(0.31, 0.25, 0.19) * exp(-8.0 * z) * (0.61 + lit);
  float halo = exp(-2.5 * abs(d - 1.0)) * (0.22 + 0.66 * lit);
  sky += vec3(0.75, 0.51, 0.25) * halo * amount;
  return mix(sky, surface, amount * (1.0 - smoothstep(1.0 - soft, 1.0 + soft, d)));
}

void main() {
  vec2 p = v_uv;
  vec2 uv = u_region.xy + u_region.zw * p;
  vec4 glass = texture(u_plate, uv);
  float r2 = dot(p, p);
  if (r2 >= 1.0 || glass.a <= 0.002) discard;
  float z = sqrt(1.0 - r2);
  float edge = smoothstep(0.03, 0.25, 1.0 - r2);
  float highlight = smoothstep(0.66, 0.88, min(glass.r, min(glass.g, glass.b)));
  float t = u_time * 0.69;
  float hot = u_reveal;
  float open = smoothstep(0.20, 0.94, hot);
  vec2 q = p * (1.40 - 0.42 * z);
  vec2 skyPoint = turn(-0.115*t + 0.65*z - 0.48*hot) * q;
  float a = cloud(skyPoint * 2.5 + vec2(0.06*t, 0.03*t));
  float b = cloud(q * 2.3 + vec2(0.15*t, -0.11*t) + 1.1*a);
  vec2 eddy = turn(1.85*a + z - t*0.084) * q;
  float silk = cloud(eddy*vec2(1.8,4.6) + 1.55*b + vec2(0.0,0.135*t));
  float ribbon = exp(-12.0 * abs(silk - 0.44 - 0.14*a));
  vec3 night = vec3(0.025, 0.028, 0.12);
  vec3 sky = mix(night, vec3(0.27, 0.072, 0.29), smoothstep(0.24, 0.76, a + 0.12*b));
  sky += vec3(0.19, 0.19, 0.45) * smoothstep(0.34, 0.79, b);
  sky += vec3(0.12, 0.54, 0.65) * smoothstep(0.39, 0.76, silk) * (1.08-a);
  float sharp = 1.0 / (1.0 + u_soft*44.0);
  float sparks = dust(8.5 * skyPoint + vec2(0.0, 0.18*t), t, 0.36, 0.84);
  float lunar = open * step(0.5, dot(u_sun, u_sun));
  sky += vec3(1.3, 0.98, 0.57) * sparks * sharp;
  if (lunar > 0.0) sky = moon(sky, p, lunar);
  float curl = 0.5*q.x + 0.18*sin(q.x*3.2 - t*0.65) + (b - 0.47)*0.62;
  float band = exp(-11.0 * abs(q.y - curl - 0.31 + 0.17*hot));
  float lace = exp(-36.0 * abs(q.y - curl - 0.31 + 0.17*hot));
  float veil = 1.0 - lunar*(1.0-smoothstep(0.18,0.43,length(p)));
  vec3 gold = vec3(1.0, 0.52, 0.18);
  sky += veil * (gold * (0.31*band + 0.22*lace) + vec3(0.20, 0.14, 0.28)*ribbon*sharp);
  float nearDust = dust(5.2*turn(t*0.17-0.66*z)*q + vec2(0.27*t, -0.14*t), t + 5.8, 0.46, 0.88);
  sky += vec3(1.44, 0.97, 0.43)*nearDust*veil*sharp;
  sky += gold * pow(1.0-z, 2.0) * (0.9 + b);
  float source = dot(p - vec2(0.0,0.79), p - vec2(0.0,0.79));
  sky += vec3(0.88, 0.43, 0.135)*exp(-8.4*source)*(1.06+0.17*sin(1.67*t));
  float mixIn = (0.50 + 0.49*hot) * (1.0-0.94*highlight) * (0.55 + 0.45*sharp);
  float mask = glass.a * edge * u_opacity * (1.0-u_hazeAmount);
  vec3 shine = (0.1*gold*band + vec3(0.29,0.21,0.12)*(sparks+nearDust)*sharp*veil) * (1.0-highlight);
  // When the focus leaves the prop, fine detail fades into the already blurred glass.
  float defocus = smoothstep(0.012, 0.10, u_soft);
  vec3 glow = vec3(0.43, 0.23, 0.65) + gold * exp(-3.5*source);
  vec4 diffuse = vec4(glow, 1.0) * (0.18 + 0.17*hot) * z;
  o = mix(vec4(sky * mixIn + shine, mixIn), diffuse, defocus) * mask;
}`;

/**
 * Only the orb's bounding quad is drawn. The preceding plate pass has bound its texture,
 * vertex array and premultiplied blending. Geometry and haze match that pass.
 * @param {WebGL2RenderingContext} gl
 * @param {{ made: WebGLProgram, uniforms: Record<string, WebGLUniformLocation | null> }} program
 * @param {import('./format.js').SceneCrystal} crystal
 * @param {number[]} rect
 * @param {{width: number, height: number, blur: number, opacity: number, seconds: number,
 *   turn: {pivot: number[], rotation: number} | null, haze: number}} view
 * @param {number} reveal
 * @returns {void}
 */
export function drawCrystal(gl, program, crystal, rect, view, reveal) {
  let [x, y, w, h] = rect;
  let radius = crystal.radius * h;
  if (!(radius > 0 && w > 0)) return;
  let [u, v] = crystal.center;
  let phase = crystal.phase === undefined ? null : crystal.phase * Math.PI / 180;
  let angle = view.turn?.rotation ?? 0;
  let slots = program.uniforms;
  gl.useProgram(program.made);
  gl.uniform4f(slots.u_rect, x + w * u - radius, y + h * v - radius, 2 * radius, 2 * radius);
  gl.uniform4f(slots.u_uv, -1, -1, 2, 2);
  gl.uniform2f(slots.u_resolution, view.width, view.height);
  gl.uniform2f(slots.u_pivot, ...(view.turn?.pivot ?? [0, 0]));
  gl.uniform2f(slots.u_turn, Math.cos(angle), Math.sin(angle));
  gl.uniform1i(slots.u_plate, 0);
  gl.uniform4f(slots.u_region, u, v, radius / w, radius / h);
  gl.uniform2f(slots.u_sun, phase === null ? 0 : Math.sin(phase), phase === null ? 0 : Math.cos(phase));
  gl.uniform1f(slots.u_soft, (view.blur + 0.6) / radius);
  gl.uniform1f(slots.u_time, view.seconds);
  gl.uniform1f(slots.u_opacity, crystal.intensity * view.opacity);
  gl.uniform1f(slots.u_reveal, reveal);
  gl.uniform1f(slots.u_hazeAmount, view.haze);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}
