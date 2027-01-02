/**
 * Changing how playfield clips and failure effects draw the play (`setPlayfieldLook`), the skin of
 * every clip that has one (`setClipSkin`) and whether game sound clips ignore the beatmap's hit
 * sounds (`setHitsounds`). Every clip owns its values, so the edit is made to the clips named and
 * to no other.
 */

import { firstProblem } from '../../field-checks.ts';
import { checkLibraryId } from '../../library/check-library-id.ts';
import { checkPlayfieldLook } from '../check-playfield-look.ts';
import { clipHasSkin } from '../clip-skins.ts';
import type { PlayfieldLook } from '../edit-timeline.ts';
import { primaryPlayfieldLook } from '../playfield-look.ts';
import { clipName, listed, placeOf, refuse, touch } from './draft.ts';
import type { Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';
import type { TimelineEdit } from './timeline-edit.ts';
import { shapeOf } from '../frame-shape.ts';

type SetPlayfieldLook = Extract<TimelineEdit, { op: 'setPlayfieldLook' }>;
type SetHitsounds = Extract<TimelineEdit, { op: 'setHitsounds' }>;
type SetClipSkin = Extract<TimelineEdit, { op: 'setClipSkin' }>;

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
    if (clip.kind !== 'playfield' && clip.kind !== 'fail') {
      refuse(
        `${clipName(clip)} is not a playfield or a failure effect, so it has no gameplay look`,
      );
    }
  }
  for (const id of ids) {
    const { clip } = touch(draft, id, 'own');
    if (clip.kind !== 'playfield' && clip.kind !== 'fail') continue;
    const next = { ...(clip.look ?? primaryPlayfieldLook(draft.tl)), ...edit.patch };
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

/**
 * Sets the skin and the beatmap-skin switch of the clips named that have them. `edit.skinId` goes
 * to every clip (an element that has no switch yet gets it, off, so that it is complete);
 * `edit.ignoreBeatmapSkin` to those that have the choice, and is refused when none does.
 */
export function setClipSkin(draft: Draft, edit: SetClipSkin): Outcome {
  const { skinId, ignoreBeatmapSkin } = edit;
  if (skinId === undefined && ignoreBeatmapSkin === undefined) refuse('There is nothing to set');
  if (skinId !== undefined) {
    const problem = firstProblem(() => checkLibraryId(skinId, 'skinId'));
    if (problem !== null) refuse(`Not a skin of the library: ${problem}`);
  }
  if (ignoreBeatmapSkin !== undefined && typeof ignoreBeatmapSkin !== 'boolean') {
    refuse('Ignore beatmap skin is on or off');
  }
  const ids = listed(draft, edit.clips);
  for (const id of ids) {
    const { clip } = placeOf(draft, id);
    if (!clipHasSkin(clip, shapeOf(draft.tl), draft.ctx.styles))
      refuse(`${clipName(clip)} has no skin`);
  }
  let switched = 0;
  for (const id of ids) {
    const { clip } = touch(draft, id, 'own');
    if (!clipHasSkin(clip, shapeOf(draft.tl), draft.ctx.styles)) continue;
    switch (clip.kind) {
      case 'playfield':
      case 'fail': {
        const look: PlayfieldLook = { ...(clip.look ?? primaryPlayfieldLook(draft.tl)) };
        if (skinId !== undefined) look.skinId = skinId;
        if (ignoreBeatmapSkin !== undefined) look.ignoreBeatmapSkin = ignoreBeatmapSkin;
        clip.look = look;
        switched++;
        break;
      }
      case 'gameplayAudio':
      case 'storyboardAudio':
        if (skinId !== undefined) clip.skinId = skinId;
        break;
      default:
        if (skinId !== undefined) clip.skinId = skinId;
        if (ignoreBeatmapSkin !== undefined) clip.ignoreBeatmapSkin = ignoreBeatmapSkin;
        else if (clip.ignoreBeatmapSkin === undefined) clip.ignoreBeatmapSkin = false;
        switched++;
    }
  }
  if (skinId === undefined && switched === 0) {
    refuse('None of those clips can ignore the beatmap skin');
  }
  const what =
    skinId !== undefined && ignoreBeatmapSkin !== undefined
      ? 'Skin'
      : skinId !== undefined
        ? 'Change skin'
        : 'Ignore beatmap skin';
  return { label: `${what} of ${subject(draft, ids)}` };
}
