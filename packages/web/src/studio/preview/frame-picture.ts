/** One frame of the video as a PNG of the export's size, drawn by a renderer of its own. */

import { el } from '../../dom.ts';
import { Abandoned } from '../../export/frame-run.ts';
import type { FrameHost } from './frame-host.ts';
import { loadFrame } from './frame-load.ts';
import { PreviewRenderer } from './preview-renderer.ts';
import type { PreviewRendererInput, PreviewScenes } from './preview-renderer.ts';

export interface FramePicture {
  readonly png: Uint8Array;
  readonly warnings: readonly string[];
}

const DRIVER_LOST = 'The graphics driver stopped responding. Save the frame again.';

/** Null once `gone` says that what the frame is drawn from was let go of. */
export async function drawPicture(
  input: Omit<PreviewRendererInput, 'container'>,
  scenes: PreviewScenes | null,
  index: number,
  gone: () => boolean,
): Promise<Uint8Array | null> {
  const container = el('div', { class: 'frame-picture', attrs: { 'aria-hidden': 'true' } });
  document.body.append(container);
  let renderer: PreviewRenderer | null = null;
  try {
    renderer = await PreviewRenderer.create({ ...input, container });
    renderer.sync(input.project, scenes);
    await renderer.prepare();
    if (gone()) return null;
    await renderer.draw(index, {
      jump: 'restart',
      quick: false,
      wait: true,
      full: true,
      abandon: gone,
      progress: () => {},
    });
    if (renderer.lost) throw new Error(DRIVER_LOST);
    if (!renderer.complete) throw new Error('A card in this frame could not be drawn.');
    const png = await renderer.png();
    // A canvas whose context is lost still gives a picture: an empty one.
    if (renderer.lost) throw new Error(DRIVER_LOST);
    return png;
  } catch (error) {
    if (gone() || error instanceof Abandoned) return null;
    throw error;
  } finally {
    renderer?.dispose();
    container.remove();
  }
}

/** The frame at video time `ms`; null when it changed while it loaded, or was let go of. */
export async function framePicture(host: FrameHost, ms: number): Promise<FramePicture | null> {
  const loaded = await loadFrame(host, ms);
  if (loaded === null) return null;
  try {
    const { input, scenes, index, warnings } = loaded;
    const png = await drawPicture(input, scenes, index, () => host.gone());
    return png && { png, warnings };
  } finally {
    loaded.release();
  }
}
