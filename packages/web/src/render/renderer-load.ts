/**
 * What a renderer is made from, loaded before it is made: the WebGL renderer (initialised unless
 * it is shared), the skin's textures and the beatmap's background picture.
 */

import { type Texture, WebGLRenderer } from 'pixi.js';
import { deviceResolution, hostFit } from './frame-fit.ts';
import { destroyImageTexture, loadImageTexture, loadSkinTextures } from './skin-textures.ts';
import type { SkinTextures } from './skin-textures.ts';
import { useSoftwareTextCanvases } from './text-canvas.ts';
import type { RendererConfig } from './types.ts';

/**
 * Loads everything `config` needs and passes it to `make`, which makes the renderer. When the
 * promise resolves, all textures are decoded and on the GPU. When anything fails, what was loaded
 * (and a WebGL renderer made here) is released.
 *
 * @throws When WebGL 2 is not available.
 */
export async function loadRendererParts<T>(
  config: RendererConfig,
  make: (renderer: WebGLRenderer, textures: SkinTextures, background: Texture | null) => T,
): Promise<T> {
  useSoftwareTextCanvases();
  const shared = config.sharedRenderer;
  const renderer = shared ?? new WebGLRenderer();
  // Started first and kept as promises: when something else fails while
  // they are still loading, what they load later is released too.
  const { sharedTextures } = config;
  const texturesLoading =
    sharedTextures === undefined ? loadSkinTextures(config.skin) : Promise.resolve(sharedTextures);
  const backgroundLoading: Promise<Texture | null> =
    config.backgroundUrl === null
      ? Promise.resolve(null)
      : loadImageTexture(config.backgroundUrl, 1).catch((error: unknown) => {
          // A missing background is not worth failing for.
          console.warn('Background image failed to load', error);
          return null;
        });
  try {
    const fixed = config.fixedSize === true;
    const fit = hostFit(config.container, config.frame, fixed);
    const [, loadedTextures, loadedBackground] = await Promise.all([
      // A shared renderer is initialised by its owner.
      shared !== undefined
        ? Promise.resolve()
        : renderer.init({
            width: fit.width,
            height: fit.height,
            resolution: fixed ? 1 : deviceResolution(),
            autoDensity: !fixed,
            antialias: false,
            backgroundColor: 0x000000,
            powerPreference: 'high-performance',
            // The export reads the canvas after drawing (WebCodecs or a read-back), maybe in a
            // later task: what was drawn must still be there.
            preserveDrawingBuffer: fixed,
          }),
      texturesLoading,
      backgroundLoading,
    ]);
    if (renderer.context.webGLVersion !== 2) {
      throw new Error('WebGL 2 is required to draw the gameplay screen');
    }
    return make(renderer, loadedTextures, loadedBackground);
  } catch (error) {
    void texturesLoading.then(
      (textures) => {
        if (sharedTextures === undefined) textures.destroy();
      },
      () => {},
    );
    void backgroundLoading.then((texture) => {
      if (texture) destroyImageTexture(texture);
    });
    if (shared === undefined) {
      try {
        renderer.destroy({ removeView: true });
      } catch {
        // The renderer may not have finished initialising; nothing more to release.
      }
    }
    throw error;
  }
}
