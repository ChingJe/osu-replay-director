/**
 * Changing how playfield clips draw the play (`setPlayfieldLook`) and whether game sound clips
 * ignore the beatmap's hit sounds (`setHitsounds`). Every clip owns its values, so the edit is
 * made to the clips named and to no other.
 */

import { firstProblem } from '../../field-checks.ts';
import { checkPlayfieldLook } from '../check-playfield-look.ts';
import type { PlayfieldLook } from '../edit-timeline.ts';
import { clipName, listed, placeOf, refuse, touch } from './draft.ts';
import type { Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';
import type { TimelineEdit } from './timeline-edit.ts';

type SetPlayfieldLook = Extract<TimelineEdit, { op: 'setPlayfieldLook' }>;
type SetHitsounds = Extract<TimelineEdit, { op: 'setHitsounds' }>;

/** What the label of a change to a field of the look calls it. */
const LOOK_LABELS: Readonly<Record<keyof PlayfieldLook, string>> = {
  skinId: 'Change skin',
  cursorSize: 'Cursor size',
  automaticCursorSize: 'Follow circle size',
  hideHit300: 'Show 300s',
  ignoreBeatmapColours: 'Ignore beatmap colours',
  ignoreBeatmapSkin: 'Ignore beatmap skin',
};

/** `of` followed by the clip, or by the number of clips, a label is about. */
function subject(draft: Draft, ids: readonly string[]): string {
  return ids.length === 1 ? `‘${clipName(placeOf(draft, ids[0]!).clip)}’` : `${ids.length} clips`;
}

export function setPlayfieldLook(draft: Draft, edit: SetPlayfieldLook): Outcome {
  const keys = Object.keys(edit.patch) as (keyof PlayfieldLook)[];
  if (keys.length === 0) refuse('There is nothing to set');
  const ids = listed(draft, edit.clips);
  for (const id of ids) {
    const { clip } = placeOf(draft, id);
    if (clip.kind !== 'playfield')
      refuse(`${clipName(clip)} is not a playfield, so it has no skin`);
  }
  for (const id of ids) {
    const { clip } = touch(draft, id, 'own');
    if (clip.kind !== 'playfield') continue;
    const next = { ...clip.look, ...edit.patch };
    // A value that is not one a look can have is a refusal, naming the field.
    const problem = firstProblem(() => checkPlayfieldLook(next, 'look'));
    if (problem !== null) refuse(`Not a valid skin setting: ${problem}`);
    clip.look = next;
  }
  const what = keys.length === 1 ? LOOK_LABELS[keys[0]!] : 'Skin & gameplay';
  return { label: `${what} of ${subject(draft, ids)}` };
}

export function setHitsounds(draft: Draft, edit: SetHitsounds): Outcome {
  if (typeof edit.ignore !== 'boolean') refuse('Ignore beatmap hitsounds is on or off');
  const ids = listed(draft, edit.clips);
  for (const id of ids) {
    const { clip } = placeOf(draft, id);
    if (clip.kind !== 'gameplayAudio') {
      refuse(`${clipName(clip)} is not game sound, so it has no hit sound choice`);
    }
  }
  for (const id of ids) {
    const { clip } = touch(draft, id, 'own');
    if (clip.kind === 'gameplayAudio') clip.ignoreBeatmapHitsounds = edit.ignore;
  }
  return { label: `Ignore beatmap hitsounds of ${subject(draft, ids)}` };
}
