/**
 * The places held on the tracks for files that are still being copied or converted: a hatched
 * block where each clip will be, with how far the import is. They are not clips of the project;
 * the timeline draws them from what the studio holds (`PendingPlacements`).
 */

import { el } from '../../dom.ts';
import { place } from './view-parts.ts';
import type { TimeAxis } from './axis.ts';

/** One block to draw. */
export interface PendingBlockView {
  readonly jobId: string;
  readonly name: string;
  /** "Converting… 37 %". */
  readonly text: string;
  /** The share of the import that is done, 0 to 1; null when it cannot be told. */
  readonly ratio: number | null;
  readonly lane: 'video' | 'audio';
  readonly track: string | null;
  readonly start: number;
  readonly duration: number;
}

/** The blocks that go in the lane of the track `track` (null: those of a new track of kind `lane`). */
export function pendingNodes(
  blocks: readonly PendingBlockView[],
  axis: TimeAxis,
  track: string | null,
  lane: 'video' | 'audio',
): HTMLElement[] {
  return blocks
    .filter((block) => block.track === track && (track !== null || block.lane === lane))
    .map((block) => {
      const node = place(
        el(
          'div',
          {
            class: 'tl-pending',
            attrs: {
              'data-pending': block.jobId,
              'data-tip': `${block.name}: ${block.text}. It becomes the clip when the file is ready; cancel it in the Media tab.`,
            },
          },
          [
            el('i', { class: 'tl-pending__bar' }),
            el('span', { class: 'tl-pending__label', text: `${block.name} · ${block.text}` }),
          ],
        ),
        axis.x(block.start),
        axis.x(block.duration),
      );
      const bar = node.firstElementChild as HTMLElement;
      bar.style.width = `${Math.round((block.ratio ?? 0) * 100)}%`;
      return node;
    });
}
