// The compositor's drawing of the effects: falling streaks (rain and hail), the colour grade and lightning. Each is a
// GL pass with the programs of shaders.js; the compositor owns the context, the unit quad and the frame order.
import { angleOf, drawnCountOf } from './effects.js';

/**
 * Draws one streak emitter: one instanced draw of `drawnCountOf` quads, or nothing when none is drawn or particles
 * are off in the state.
 *
 * @param {WebGL2RenderingContext} gl
 * @param {{ particles: { made: WebGLProgram, uniforms: Record<string, WebGLUniformLocation | null> } }} programs
 * @param {WebGLVertexArrayObject} vao the unit quad
 * @param {{
 *   particle: import('./format.js').SceneParticles,
 *   scene: import('./format.js').SceneDocument,
 *   state: import('./timeline.js').SceneState,
 *   stage: { width: number, height: number },
 *   fit: { x: number, y: number, scale: number },
 *   width: number,
 *   height: number,
 *   blur: number,
 * }} context `blur` in drawing-buffer pixels
 */
export function drawStreaks(gl, programs, vao, { particle, scene, state, stage, fit, width, height, blur }) {
  let count = drawnCountOf(particle);
  if (!count || state.particleSeconds === null || state.particleSeconds === undefined) return;
  let { particles } = programs;
  let { camera } = state;
  let k = particle.depth / (particle.depth - camera.z);
  let shift = camera.focusDepth / (particle.depth - camera.z);
  gl.useProgram(particles.made);
  gl.uniform2f(particles.uniforms.u_resolution, width, height);
  gl.uniform3f(particles.uniforms.u_fit, fit.scale, fit.x, fit.y);
  gl.uniform2f(particles.uniforms.u_stage, stage.width, stage.height);
  gl.uniform2f(particles.uniforms.u_shift, camera.x * shift, camera.y * shift);
  gl.uniform1f(particles.uniforms.u_k, k);
  gl.uniform1f(particles.uniforms.u_time, state.particleSeconds);
  gl.uniform1f(particles.uniforms.u_loopSeconds, scene.loop ? scene.durationMs / 1000 : 0);
  gl.uniform1f(particles.uniforms.u_angle, angleOf(particle, state.wind));
  gl.uniform2f(particles.uniforms.u_speed, ...particle.speed);
  gl.uniform2f(particles.uniforms.u_length, ...particle.length);
  gl.uniform2f(particles.uniforms.u_thickness, ...particle.thickness);
  gl.uniform1f(particles.uniforms.u_seed, (particle.seed ?? 0) % 4096);
  gl.uniform1f(particles.uniforms.u_blur, blur);
  gl.uniform1f(particles.uniforms.u_opacity, particle.opacity ?? 1);
  gl.uniform3f(particles.uniforms.u_colour, ...particle.colour);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.bindVertexArray(vao);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
}

/**
 * Multiplies the stage by the grade colour `mix(1, tint, strength)`.
 *
 * @param {WebGL2RenderingContext} gl
 * @param {{ grade: { made: WebGLProgram, uniforms: Record<string, WebGLUniformLocation | null> } }} programs
 * @param {WebGLVertexArrayObject} vao
 * @param {{ tint: number[], strength: number }} grade
 * @param {number} width
 * @param {number} height
 */
export function drawGrade(gl, programs, vao, grade, width, height) {
  let { grade: program } = programs;
  gl.useProgram(program.made);
  gl.uniform4f(program.uniforms.u_rect, 0, 0, width, height);
  gl.uniform2f(program.uniforms.u_resolution, width, height);
  gl.uniform3f(
    program.uniforms.u_colour,
    ...grade.tint.map((channel) => 1 + (channel - 1) * grade.strength),
  );
  gl.blendFunc(gl.DST_COLOR, gl.ZERO);
  gl.bindVertexArray(vao);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}

/**
 * Adds a white flash over the whole stage.
 *
 * @param {WebGL2RenderingContext} gl
 * @param {{ flash: { made: WebGLProgram, uniforms: Record<string, WebGLUniformLocation | null> } }} programs
 * @param {WebGLVertexArrayObject} vao
 * @param {number} amount the white, 0..1
 * @param {number} width
 * @param {number} height
 */
export function drawFlash(gl, programs, vao, amount, width, height) {
  let { flash } = programs;
  gl.useProgram(flash.made);
  gl.uniform4f(flash.uniforms.u_rect, 0, 0, width, height);
  gl.uniform2f(flash.uniforms.u_resolution, width, height);
  gl.uniform1f(flash.uniforms.u_flash, amount);
  gl.blendFunc(gl.ONE, gl.ONE);
  gl.bindVertexArray(vao);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}
