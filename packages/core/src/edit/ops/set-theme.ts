/**
 * Changing the accent colour of the clips that have a component theme (`setAccent`): the elements,
 * the cards and the failure effects. Every clip owns its theme, so the edit is made to the clips
 * named and to no other; the rest of the theme (the other colours, the fonts) stays as it was.
 */

import { HEX_COLOUR } from '../../field-checks.ts';
import type { ElementClip, FailClip, SceneClip } from '../edit-timeline.ts';
import { clipName, listed, placeOf, refuse, touch } from './draft.ts';
import type { Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';
import type { TimelineEdit } from './timeline-edit.ts';

type SetAccent = Extract<TimelineEdit, { op: 'setAccent' }>;

/** The element, card or failure clip `id`; refuses any other clip. */
function themedClipOf(draft: Draft, id: string): ElementClip | SceneClip | FailClip {
  const { clip } = placeOf(draft, id);
  if (clip.kind !== 'element' && clip.kind !== 'scene' && clip.kind !== 'fail') {
    refuse(`${clipName(clip)} has no theme`);
  }
  return clip;
}

export function setAccent(draft: Draft, edit: SetAccent): Outcome {
  if (!HEX_COLOUR.test(edit.accent)) refuse(`${edit.accent} is not a colour #rrggbb`);
  const clips = listed(draft, edit.clips).map((id) => themedClipOf(draft, id));
  for (const clip of clips) {
    touch(draft, clip.id);
    clip.theme = { ...clip.theme, accent: edit.accent };
  }
  return {
    label: `Theme accent of ${clips.length === 1 ? clipName(clips[0]!) : `${clips.length} clips`}`,
  };
}
