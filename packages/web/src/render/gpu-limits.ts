/** What the GPU allows, asked once of a context of its own. */

/** The side a WebGL 2 texture is sure to have, for when the GPU cannot be asked. */
const SURE_SIDE = 4096;

let side: number | null = null;

/** The largest side, in pixels, of a texture on this computer's GPU. */
export function maxTextureSide(): number {
  if (side !== null) return side;
  side = SURE_SIDE;
  try {
    const gl = new OffscreenCanvas(1, 1).getContext('webgl2');
    if (gl !== null) {
      const asked: unknown = gl.getParameter(gl.MAX_TEXTURE_SIZE);
      if (typeof asked === 'number' && asked > 0) side = asked;
      // The context was only for the question: given back at once.
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    // No OffscreenCanvas or WebGL 2 here: the side every WebGL 2 GPU has.
  }
  return side;
}
