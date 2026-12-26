/** What the GPU allows, asked once of a context of its own. */

/** The side a WebGL 2 texture is sure to have, for when the GPU cannot be asked. */
const SURE_SIDE = 4096;

/** Undefined until asked; null when the GPU could not be asked. */
let asked: number | null | undefined;

/** The largest side, in pixels, of a texture on this computer's GPU; null when it cannot be asked. */
export function askedTextureSide(): number | null {
  if (asked !== undefined) return asked;
  asked = null;
  try {
    const gl = new OffscreenCanvas(1, 1).getContext('webgl2');
    if (gl !== null) {
      const side: unknown = gl.getParameter(gl.MAX_TEXTURE_SIZE);
      if (typeof side === 'number' && side > 0) asked = side;
      // The context was only for the question: given back at once.
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    // No OffscreenCanvas or WebGL 2 here.
  }
  return asked;
}

/** {@link askedTextureSide}, or the side every WebGL 2 GPU has when the GPU cannot be asked. */
export function maxTextureSide(): number {
  return askedTextureSide() ?? SURE_SIDE;
}
