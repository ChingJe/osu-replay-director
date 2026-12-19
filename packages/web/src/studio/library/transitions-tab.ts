/**
 * The library's Transitions tab: the transitions that can be put on the timeline, each a row to
 * drag onto a clip's start or end, or onto a cut between two clips of a track (the timeline shows
 * where it may go while the row is dragged, see `timeline/transition-drop.ts`).
 */

import { TRANSITION_DEFAULT_MS } from '@ord/core/edit';
import type { TransitionKind } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { bin } from './bin.ts';
import type { BinState } from './bin.ts';
import { icon } from '../../ui/icons.ts';
import { seconds, TRANSITION_NAMES, TRANSITION_TAGS } from '../timeline/transition-view.ts';
import { startTransitionDrag } from '../timeline/transition-drop.ts';

/** What each kind does, as the hover tip of its row says it. */
const TIPS: Readonly<Record<TransitionKind, string>> = {
  crossDissolve:
    'At a cut the two clips blend; on a clip’s start or end it fades over the tracks below. Drop it on a start, an end or a cut.',
  dipToBlack:
    'The clip fades through black. Black is opaque, so it hides the tracks below; tracks above are not affected.',
};

const KINDS: readonly TransitionKind[] = ['crossDissolve', 'dipToBlack'];

/** One row: the tag, the name and how long it plays at first. */
function row(kind: TransitionKind): HTMLElement {
  const node = el(
    'div',
    {
      class: 'studio-addable studio-transition',
      attrs: {
        'data-transition-row': kind,
        'data-focus-key': `transition:${kind}`,
        'data-tip': TIPS[kind],
      },
    },
    [
      el('span', { class: 'studio-thumb studio-transition__tag', attrs: { 'data-kind': kind } }, [
        el('span', { text: TRANSITION_TAGS[kind] }),
      ]),
      el('span', { class: 'studio-transition__name', text: TRANSITION_NAMES[kind] }),
      el('span', { class: 'studio-transition__use', text: seconds(TRANSITION_DEFAULT_MS) }),
      icon('grip-vertical', 'sm'),
    ],
  );
  node.draggable = true;
  node.addEventListener('dragstart', (event) => startTransitionDrag(event, kind));
  return node;
}

/** The content of the Transitions tab. */
export function transitionsTab(bins: BinState): HTMLElement[] {
  return bin(
    bins,
    {
      id: 'transitions-video',
      title: 'Video transitions',
      count: KINDS.length,
      help: 'transitions',
    },
    KINDS.map(row),
  );
}
