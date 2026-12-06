/** The mark on the row of the layout preset new projects start from, in the Layouts tab. */

import { el } from '../../dom.ts';
import { icon } from '../../ui/icons.ts';

const START_TIP = 'New projects start from this layout preset. Change it in Settings › Playback.';

/** The icon after the name of that row, with its tip and its label. */
export function startMark(): HTMLElement {
  return el(
    'span',
    {
      class: 'studio-layout-preset__start',
      attrs: { role: 'img', 'aria-label': START_TIP, 'data-tip': START_TIP },
    },
    [icon('file-plus')],
  );
}
