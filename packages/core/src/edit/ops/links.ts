/**
 * The edits of links: link any number of clips, and take clips out of their links.
 *
 * A link is metadata, not content: Link and Unlink are allowed on clips of a locked track (as in
 * Premiere), so these edits never check the lock of a track.
 */

import { EDIT_LIMITS } from '../limits.ts';
import {
  dropLinksOf,
  listed,
  newId,
  partnersOf,
  placeOf,
  quoted,
  refuse,
  sortLinks,
} from './draft.ts';
import type { Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';

/** `‘A’`, `‘A’ and ‘B’`, or `3 clips`. */
function describe(draft: Draft, ids: readonly string[]): string {
  if (ids.length === 1) return quoted(draft, placeOf(draft, ids[0]!).clip);
  if (ids.length === 2) {
    return `${quoted(draft, placeOf(draft, ids[0]!).clip)} and ${quoted(draft, placeOf(draft, ids[1]!).clip)}`;
  }
  return `${ids.length} clips`;
}

/**
 * Links the clips into one link. A listed clip that is already in a link brings its link's other
 * clips along, so the old links join into the new one (as when linked clips are linked again in a
 * video editor).
 */
export function linkClips(draft: Draft, ids: readonly string[]): Outcome {
  const own = listed(draft, ids);
  if (own.length < 2) refuse('Select two or more clips to link them.');
  const members = new Set(own);
  for (const id of own) for (const partner of partnersOf(draft, id)) members.add(partner);
  const joined = draft.tl.links.filter((link) => link.clips.some((id) => members.has(id)));
  const rest = draft.tl.links.filter((link) => !joined.includes(link));
  if (rest.length >= EDIT_LIMITS.links)
    refuse(`A time line holds at most ${EDIT_LIMITS.links} links`);
  const clips = [...members].sort();
  // One link of them all: it keeps the id (and the fades setting) of the first link it takes over.
  const first = joined[0];
  draft.tl.links = [
    ...rest,
    {
      id: first?.id ?? newId(draft, `link-${clips[0]!}`),
      clips,
      fadesLinked: first?.fadesLinked ?? true,
    },
  ];
  sortLinks(draft);
  return { label: `Link ${describe(draft, clips)}`, select: clips };
}

/**
 * Takes the clips out of their links; the others of a link stay linked, unless fewer than two are
 * left, which dissolves it.
 */
export function unlinkClips(draft: Draft, ids: readonly string[]): Outcome {
  const own = listed(draft, ids);
  const linked = own.filter((id) => partnersOf(draft, id).length > 0);
  if (linked.length === 0) {
    refuse(
      own.length === 1
        ? `${quoted(draft, placeOf(draft, own[0]!).clip)} is not linked`
        : 'None of the selected clips is linked',
    );
  }
  dropLinksOf(draft, new Set(linked));
  return { label: `Unlink ${describe(draft, linked)}`, select: own };
}
