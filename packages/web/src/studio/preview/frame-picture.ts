/**
 * One frame of the video as a PNG of the export's size: drawn by a renderer of its own from what
 * the export would draw it from, so that neither the preview's frame rate nor what the monitor
 * shows meanwhile is in it.
 */

import { el } from '../../dom.ts';
import { Abandoned } from '../../export/frame-run.ts';
import { PreviewRenderer } from './preview-renderer.ts';
import type { PreviewRendererInput, PreviewScenes } from './preview-renderer.ts';
import { frameIndexAt } from './preview-transport.ts';

/**
 * The frame at video time `ms` of a video `duration` ms long; null once `gone` says that what it
 * is drawn from was let go of.
 */
export async function framePicture(
  input: Omit<PreviewRendererInput, 'container'>,
  scenes: PreviewScenes | null,
  ms: number,
  duration: number,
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
    await renderer.draw(frameIndexAt(ms, 1000 / input.fps, duration), {
      jump: 'restart',
      quick: false,
      wait: true,
      full: true,
      abandon: gone,
      progress: () => {},
    });
    if (!renderer.complete) throw new Error('The card in this frame cannot be drawn.');
    return await renderer.png();
  } catch (error) {
    if (gone() || error instanceof Abandoned) return null;
    throw error;
  } finally {
    renderer?.dispose();
    container.remove();
  }
}
