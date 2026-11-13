/**
 * The library's Transitions tab: the transitions that can be put on the timeline, each a row to
 * drag onto a clip's start or end, or onto a cut between two clips of a track (the timeline shows
 * where it may go while the row is dragged, see `timeline/transition-drop.ts`).
 */

import { TRANSITION_DEFAULT_MS } from '@ord/core/edit';
import type { TransitionKind } from '@ord/core/edit';
import { el } from '../dom.ts';
import { icon } from '../ui/icons.ts';
import { seconds, TRANSITION_NAMES, TRANSITION_TAGS } from './timeline/transition-view.ts';
import { startTransitionDrag } from './timeline/transition-drop.ts';

/** What each kind does, as the row says it. */
const DESCRIPTIONS: Readonly<Record<TransitionKind, string>> = {
  crossDissolve:
    'At a cut the two clips blend. On a clip’s start or end the clip fades in or out over whatever is below it.',
  dipToBlack:
    'Through black. On a start it fades in from black, on an end it fades out to black.',
};

const KINDS: readonly TransitionKind[] = ['crossDissolve', 'dipToBlack'];

/** One row: the tag, the name, what it does, where it goes and how long it plays at first. */
function row(kind: TransitionKind): HTMLElement {
  const node = el(
    'div',
    {
      class: 'studio-addable studio-transition',
      attrs: { 'data-transition-row': kind, title: 'Drag it onto the timeline' },
    },
    [
      el('span', { class: 'studio-thumb studio-transition__tag', attrs: { 'data-kind': kind } }, [
        el('span', { text: TRANSITION_TAGS[kind] }),
      ]),
      el('span', { class: 'studio-transition__text' }, [
        el('span', { class: 'studio-transition__name', text: TRANSITION_NAMES[kind] }),
        el('span', { class: 'studio-transition__desc', text: DESCRIPTIONS[kind] }),
        el('span', {
          class: 'studio-transition__use',
          text: `start · end · cut · ${seconds(TRANSITION_DEFAULT_MS)}`,
        }),
      ]),
      icon('grip-vertical', 'sm'),
    ],
  );
  node.draggable = true;
  node.addEventListener('dragstart', (event) => startTransitionDrag(event, kind));
  return node;
}

/** The content of the Transitions tab. */
export function transitionsTab(): HTMLElement[] {
  return [
    el('div', { class: 'studio-sec', text: 'Video transitions' }),
    ...KINDS.map(row),
    el('p', {
      class: 'studio-note',
      text: 'Drop one on a clip’s start or end, or on the cut between two clips on the same track. On a cut, where you drop it sets the alignment: the left third ends at the cut, the middle one is centered on it, the right one starts at it. Dropping on an edge that has a transition replaces it.',
    }),
  ];
}
