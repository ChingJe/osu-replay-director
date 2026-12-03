/**
 * The name of the graphics adapter a WebGL context draws on, for the log: a report of a video
 * that came out wrong or not at all is read with the graphics card in view. The name is the
 * driver's own (`WEBGL_debug_renderer_info`'s unmasked renderer, else the plain renderer string).
 */

/** The longest adapter name kept (a driver's string is short; this only bounds a bad one). */
const MAX_ADAPTER_NAME = 200;

/** The parts of a WebGL context the name is read from. */
export interface AdapterContext {
  getExtension(name: 'WEBGL_debug_renderer_info'): { UNMASKED_RENDERER_WEBGL: number } | null;
  getParameter(parameter: number): unknown;
  readonly RENDERER: number;
}

/** The adapter's name, or null when the driver gives none. */
export function graphicsAdapterName(gl: AdapterContext): string | null {
  try {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    return typeof name === 'string' && name.trim() !== ''
      ? name.trim().slice(0, MAX_ADAPTER_NAME)
      : null;
  } catch {
    return null;
  }
}
