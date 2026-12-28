/** Project the last displayed frame between the canvas and CSS coordinates.
 * @param {HTMLCanvasElement} canvas
 * @param {ReturnType<typeof import('./compositor.js').createSceneCompositor>} compositor
 * @param {number} dpr
 */
export function sceneView(canvas, compositor, dpr) {
  return {
    /**
     * What the last frame shows at a point of the viewport, near to far: a plate where it is not clear, or an actor
     * where its avatar draws; null for none (see pickItem).
     *
     * @param {number} clientX
     * @param {number} clientY
     * @returns {{ kind: 'plate' | 'actor', id: string, depth: number } | null}
     */
    pick(clientX, clientY) {
      let box = canvas.getBoundingClientRect();
      return compositor.pick(((clientX - box.left) / box.width) * canvas.width, ((clientY - box.top) / box.height) * canvas.height);
    },
    /**
     * Where a layer is drawn in the last frame, in CSS pixels of the canvas (top left origin): `x` and `y` the centre
     * after its swing, `width` and `height` the drawn size before it, `scale` CSS pixels per stage unit, `rotation`
     * in radians (clockwise), `opacity`, `visible`, `composition`. Null for an unknown id, before the first frame or
     * while the context is lost. Place page text with translate(x px, y px) translate(-50%, -50%) rotate(rotation rad).
     *
     * @param {string} id
     * @returns {{ x: number, y: number, width: number, height: number, scale: number, rotation: number, opacity: number, visible: boolean, composition: string } | null}
     */
    layerPlace(id) {
      let at = compositor.place(id);
      if (!at) return null;
      return {
        ...at,
        x: at.x / dpr,
        y: at.y / dpr,
        width: at.width / dpr,
        height: at.height / dpr,
        scale: at.scale / dpr,
      };
    },
  };
}
