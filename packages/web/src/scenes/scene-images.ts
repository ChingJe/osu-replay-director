/** The pictures a scene shows: the player's avatar and the beatmap's background. */

import type { Texture } from 'pixi.js';
import { loadImageTexture } from '../render/skin-textures.ts';

/**
 * Loads an image into a texture; null when there is none or it cannot be read. Fetched rather
 * than given to an `<img>`: an image of another origin (the library's `ord://` files) would
 * taint the canvas, and WebGL refuses to upload it.
 */
export async function loadTexture(url: string | null): Promise<Texture | null> {
  if (url === null) return null;
  try {
    return await loadImageTexture(url, 1);
  } catch (error) {
    console.warn(`A scene picture was not loaded: ${url}`, error);
    return null;
  }
}
