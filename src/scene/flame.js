// A practical light in the same projection and draw order as its wax or lamp.
// Local coordinates are in flame heights, measured upwards from the wick.
export const FLAME_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform float u_time;
uniform float u_soft;
uniform float u_opacity;
uniform vec3 u_haze;
uniform float u_hazeAmount;
out vec4 o;

void main() {
  float t = u_time;
  float breath = 0.035 * sin(t * 7.1) + 0.024 * sin(t * 10.8 + 1.9) + 0.017 * sin(t * 17.7);
  float y = v_uv.y / (1.0 + breath);
  float rise = clamp(y, 0.0, 1.0);
  float lean = 0.083 * sin(3.4 * t) + 0.043 * sin(t * 6.62 + 0.9);
  float bend = 0.021 * sin(t * 12.4 - y * 6.5) + 0.012 * sin(t * 17.9 - y * 8.1);
  float x = v_uv.x - rise * (lean * rise + bend);
  float w = 0.36 * sqrt(max(0.0, rise + 0.042)) * pow(1.0 - rise, 1.28);
  float edge = max(abs(x) - w, max(-y - 0.038, y - 1.0));
  float soft = 0.012 + u_soft;
  float plume = 1.0 - smoothstep(-soft, soft, edge);
  float hot = 1.0 - smoothstep(-0.026 - soft, 0.016 + soft, edge + 0.019 + 0.034 * rise);
  float blue = (1.0 - smoothstep(0.01, 0.17, y));
  float dark = 1.0 - smoothstep(0.02, 0.085 + u_soft, length(vec2(x, 0.38 * (y - 0.055))));
  vec3 rim = vec3(1.0, 0.42 + 0.19 * (1.0 - rise), 0.048);
  vec3 core = mix(rim, vec3(1.0, 0.985, 0.79), hot);
  core = mix(core, vec3(0.42, 0.59, 1.0), blue * 0.84);
  float light = plume * (1.0 - dark * 0.86) / (1.0 + u_soft * 3.0);
  vec2 q = vec2(x, (y - 0.33) * 0.64);
  float glow = 0.56 * exp(-11.0 * dot(q,q)) + 0.145 * exp(-2.9 * dot(q,q));
  glow += 0.20 * exp(-28.0 * dot(v_uv,v_uv));
  glow *= (1.0 + breath) * (1.0 - smoothstep(1.02, 1.33, length(v_uv - vec2(0, 0.32))));
  vec3 rgb = core * light + vec3(1.0, 0.53, 0.107) * glow * (1.0 - light);
  float alpha = light + glow * 0.24 * (1.0 - light);
  o = vec4(mix(rgb, u_haze * alpha, u_hazeAmount), alpha) * u_opacity;
}`;

/**
 * Draw after the plate with the plate quad and premultiplied blending still active.
 * @param {WebGL2RenderingContext} gl
 * @param {{ made: WebGLProgram, uniforms: Record<string, WebGLUniformLocation | null> }} program
 * @param {import('./format.js').SceneLayer} layer
 * @param {number[]} rect Projected plate in buffer pixels before rotation.
 * @param {{
 *   width: number, height: number, blur: number, opacity: number,
 *   turn: { pivot: number[], rotation: number } | null,
 *   haze: number, colour?: number[], seconds: number,
 * }} view Projection, lighting and clock shared with the plate.
 */
export function drawFlames(gl, program, layer, rect, view) {
  let [x, y, w, h] = rect;
  let u = program.uniforms;
  let angle = view.turn?.rotation ?? 0;
  gl.useProgram(program.made);
  gl.uniform2f(u.u_resolution, view.width, view.height);
  gl.uniform2f(u.u_pivot, ...(view.turn?.pivot ?? [0, 0]));
  gl.uniform2f(u.u_turn, Math.cos(angle), Math.sin(angle));
  gl.uniform1f(u.u_opacity, view.opacity);
  gl.uniform3f(u.u_haze, ...(view.colour ?? [0, 0, 0]));
  gl.uniform1f(u.u_hazeAmount, view.haze);
  gl.uniform4f(u.u_uv, -1.35, 1.68, 2.7, -2.7);
  for (let { wick, height, seed = 0 } of layer.flames ?? []) {
    let size = height * h;
    if (!(size > 0)) continue;
    gl.uniform4f(u.u_rect, x + w * wick[0] - 1.35 * size, y + h * wick[1] - 1.68 * size, 2.7 * size, 2.7 * size);
    gl.uniform1f(u.u_soft, (view.blur + 0.55) / size);
    gl.uniform1f(u.u_time, view.seconds + seed % 1000);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
