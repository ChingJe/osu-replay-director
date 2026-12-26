/** What the GPU allows, asked of a context of its own. */

/**
 * The side assumed when the GPU cannot be asked: above the 2,048 that WebGL 2 promises (the least
 * MAX_TEXTURE_SIZE of OpenGL ES 3.0), which nearly every GPU in use exceeds.
 */
const SURE_SIDE = 4096;
/** How long a GPU that could not be asked is not asked again, ms (its process may be starting again). */
const ASK_AGAIN_AFTER_MS = 5000;

/** Undefined until the GPU has answered. */
let asked: number | undefined;
/** When the GPU could not be asked last (`performance.now()`); null when it has not failed. */
let failedAt: number | null = null;

function ask(): number | null {
  try {
    const gl = new OffscreenCanvas(1, 1).getContext('webgl2');
    if (gl === null) return null;
    try {
      const side: unknown = gl.getParameter(gl.MAX_TEXTURE_SIZE);
      return typeof side === 'number' && side > 0 ? side : null;
    } finally {
      // The context was only for the question: given back at once.
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    // No OffscreenCanvas or WebGL 2 here.
    return null;
  }
}

/** The largest side, in pixels, of a texture on this computer's GPU; null when it cannot be asked. */
export function askedTextureSide(): number | null {
  if (asked !== undefined) return asked;
  if (failedAt !== null && performance.now() - failedAt < ASK_AGAIN_AFTER_MS) return null;
  const side = ask();
  if (side === null) failedAt = performance.now();
  else asked = side;
  return side;
}

/** {@link askedTextureSide}, or the side nearly every GPU has when the GPU cannot be asked. */
export function maxTextureSide(): number {
  return askedTextureSide() ?? SURE_SIDE;
}
