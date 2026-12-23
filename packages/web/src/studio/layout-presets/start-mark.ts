/** The mark on the row of the layout preset new projects of a shape start from, in the Layouts tab. */

import type { FrameShape } from '@ord/core';
import { el } from '../../dom.ts';
import { icon } from '../../ui/icons.ts';

const STARTED: Readonly<Record<FrameShape, string>> = {
  horizontal: 'New projects',
  vertical: 'New vertical versions',
};

/** The icon after the name of that row, with its tip and its label. */
export function startMark(shape: FrameShape): HTMLElement {
  const tip = `${STARTED[shape]} start from this layout preset. Change it in Settings › Playback.`;
  return el(
    'span',
    {
      class: 'studio-layout-preset__start',
      attrs: { role: 'img', 'aria-label': tip, 'data-tip': tip },
    },
    [icon('file-plus')],
  );
}
