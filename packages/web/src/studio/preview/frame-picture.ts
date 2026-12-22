/** One frame of the video as a PNG of the export's size, drawn by a renderer of its own. */

import { timelineEnd } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { Abandoned } from '../../export/frame-run.ts';
import { loadFrame } from './frame-load.ts';
import type { FrameLoadInput } from './frame-load.ts';
import { PreviewRenderer } from './preview-renderer.ts';
import type { PreviewRendererInput, PreviewScenes } from './preview-renderer.ts';
import { frameIndexAt } from './preview-transport.ts';

export interface FramePicture {
  readonly png: Uint8Array;
  /** What the frame is drawn without, for the user. */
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

export type FramePictureSource = Omit<FrameLoadInput, 'index'> &
  Omit<PreviewRendererInput, 'container' | 'size' | 'fps' | 'motionBlur'>;

/** The frame at video time `ms`; null when its session was let go of meanwhile. */
export async function framePicture(
  source: FramePictureSource,
  ms: number,
): Promise<FramePicture | null> {
  const { width, height, fps, motionBlur } = source.video;
  const index = frameIndexAt(ms, 1000 / fps, timelineEnd(source.project.timeline));
  const gone = () => source.gone();
  const loaded = await loadFrame({ ...source, index });
  if (loaded === null) return null;
  try {
    const input = { ...source, project: loaded.project, size: { width, height }, fps, motionBlur };
    const png = await drawPicture(input, loaded.scenes, index, gone);
    return png && { png, warnings: loaded.warnings };
  } finally {
    loaded.release();
  }
}
