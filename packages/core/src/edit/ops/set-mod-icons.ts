/**
 * Choosing the skin whose mod icons element and card clips draw (`setModIcons`). Every clip owns
 * its choice, so an edit is made to the clips named and to no other; a clip whose style draws no
 * mod icons is left as it is (its style is what offers the choice). A clip with no skin has no
 * `skinId` at all and draws text badges.
 */

import { firstProblem } from '../../field-checks.ts';
import { checkLibraryId } from '../../library/check-library-id.ts';
import { clipReadsModIcons } from '../../styles/mod-icon-reads.ts';
import type { ElementClip, SceneClip } from '../edit-timeline.ts';
import { clipName, listed, placeOf, refuse, touch } from './draft.ts';
import type { Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';
import type { TimelineEdit } from './timeline-edit.ts';
import { shapeOf } from '../frame-shape.ts';
import { styledOwnerOf } from '../styled-owner.ts';

type SetModIcons = Extract<TimelineEdit, { op: 'setModIcons' }>;

/** A clip that can draw mod icons. */
type IconClip = ElementClip | SceneClip;

function iconClipOf(draft: Draft, id: string): IconClip {
  const { clip } = placeOf(draft, id);
  if (clip.kind !== 'element' && clip.kind !== 'scene') {
    refuse(`${clipName(clip)} draws no mods`);
  }
  return clip;
}

/** Whether the style `clip` is drawn in draws mod icons. */
function readsIcons(draft: Draft, clip: Readonly<IconClip>): boolean {
  return clipReadsModIcons(draft.ctx.styles, styledOwnerOf(clip, shapeOf(draft.tl)));
}

/**
 * Sets the skin of the mod icons of the clips listed whose style draws them: `skinId`, or text
 * badges for null (which every clip listed takes, whatever its style). Refuses when none of them
 * draws mod icons, or the id is not a library id.
 */
export function setModIcons(draft: Draft, edit: SetModIcons): Outcome {
  if (edit.skinId !== null) {
    const problem = firstProblem(() => checkLibraryId(edit.skinId, 'skinId'));
    if (problem !== null) refuse(`Not a skin of the library: ${problem}`);
  }
  const clips = listed(draft, edit.clips).map((id) => iconClipOf(draft, id));
  // Taking the skin off reaches every clip named (a style that draws no icons can have kept one);
  // choosing one is for the clips whose style draws them.
  const shown = edit.skinId === null ? clips : clips.filter((clip) => readsIcons(draft, clip));
  const subject = (those: readonly IconClip[]): string =>
    those.length === 1 ? clipName(those[0]!) : `${those.length} clips`;
  if (shown.length === 0) refuse(`${subject(clips)} does not draw mod icons`);
  for (const clip of shown) {
    touch(draft, clip.id);
    if (edit.skinId === null) delete clip.skinId;
    else clip.skinId = edit.skinId;
  }
  return { label: `Mod icons of ${subject(shown)}` };
}
