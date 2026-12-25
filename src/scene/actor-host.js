// Hosts an actor's skeletal avatar in the scene's one WebGL2 context, sized for the composition in use. The player
// reads its composition and fit through `layout` each time it hosts an actor, so a resize changes the next one.
import { atlasAlpha, createSkeletalAvatar, loadAvatar } from '../avatar/avatar.js';
import { findBottomCuts } from '../avatar/cut.js';
import { nearestScale } from './geometry.js';
import { placed } from './format.js';

/**
 * @param {{
 *   gl: WebGL2RenderingContext,
 *   url: (path: string) => string,
 *   maxTextureSize: number,
 *   reducedMotion: boolean,
 *   compositor: () => any,
 *   layout: () => { name: 'desktop' | 'portrait', fit: { scale: number } },
 * }} context
 */
export function createActorHost({ gl, url, maxTextureSize, reducedMotion, compositor, layout }) {
  /**
   * An actor's avatar hosted in this context. `uncut()` is true when no layer of its atlas ends in a bottom cut, so no
   * nearer layer has to cover its bottom line; it reads the atlas pixels once, when first asked (by an editor's checks),
   * so playback never pays for it.
   *
   * @param {import('./format.js').SceneDocument} doc
   * @param {import('./format.js').SceneActor} actor
   */
  return async (doc, actor) => {
    let { name, fit } = layout();
    let at = placed(doc, name, actor);
    let tall = at.height * fit.scale * nearestScale(doc.compositions[name], at.depth);
    let loaded = await loadAvatar(url(actor.src), {
      pixelsPerUnit: (avatar) => tall / avatar.canvas.height,
      maxTextureSize,
    });
    let live = createSkeletalAvatar({
      gl,
      avatar: loaded.avatar,
      atlas: loaded.atlas,
      sha256: loaded.sha256,
      reducedMotion,
      blinkWhenStill: true,
      mask: () => compositor().mask(),
      target: () => compositor().target(),
    });
    if (actor.overrides) {
      let response = await fetch(url(actor.overrides));
      if (response.ok) live.applyOverrides(await response.json());
    }
    let image = /** @type {any} */ (loaded.atlas);
    let uncut = null;
    return {
      id: actor.id,
      src: actor.src,
      gaze: actor.gaze ?? 'pointer',
      live,
      canvas: loaded.avatar.canvas,
      uncut: () => (uncut ??= findBottomCuts(loaded.avatar, {
        width: image.naturalWidth || image.width,
        height: image.naturalHeight || image.height,
      }, atlasAlpha(loaded.atlas)).size === 0),
    };
  };
}
