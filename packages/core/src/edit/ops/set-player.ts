/**
 * Changing the player values of element and card clips (`setPlayer`, `setPlayerPictures`,
 * `resetPlayer`): what a clip shows of the player in place of the replay's and the osu! website's.
 * Every clip owns its values, so an edit is made to the clips named and to no other; a clip whose
 * style shows no such value is left alone (its style is what offers the field), and one with no
 * value of its own left has no `player` at all.
 */

import { copyData, firstProblem } from '../../field-checks.ts';
import {
  PLAYER_FIELDS,
  checkPlayerOverrides,
  overriddenFields,
} from '../../styles/player-overrides.ts';
import type { PlayerField, PlayerOverrides } from '../../styles/player-overrides.ts';
import { playerFieldsOf } from '../../scenes/stored-options.ts';
import type { ElementClip, SceneClip } from '../edit-timeline.ts';
import { clipName, listed, placeOf, refuse, touch } from './draft.ts';
import type { Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';
import type { TimelineEdit } from './timeline-edit.ts';

type SetPlayer = Extract<TimelineEdit, { op: 'setPlayer' }>;
type SetPlayerPictures = Extract<TimelineEdit, { op: 'setPlayerPictures' }>;
type ResetPlayer = Extract<TimelineEdit, { op: 'resetPlayer' }>;

/** What a field is called in the history's labels. */
const LABELS: Readonly<Record<PlayerField, string>> = {
  name: 'name',
  avatar: 'picture',
  country: 'country',
  globalRank: 'global rank',
  countryRank: 'country rank',
  pp: 'profile pp',
  accuracy: 'accuracy',
  level: 'level',
  playCount: 'play count',
  playTime: 'play time',
  cover: 'cover',
  badges: 'badges',
  monthly: 'plays per month',
  place: 'place',
  ppGain: 'pp gain',
};

/** A clip with player values of its own. */
type PlayerClip = ElementClip | SceneClip;

/** The element or card clip `id`; refuses any other clip. */
function playerClipOf(draft: Draft, id: string): PlayerClip {
  const { clip } = placeOf(draft, id);
  if (clip.kind !== 'element' && clip.kind !== 'scene') {
    refuse(`${clipName(clip)} shows no player`);
  }
  return clip;
}

/** The fields the style of `clip` shows. */
function fieldsOf(draft: Draft, clip: Readonly<PlayerClip>): PlayerField[] {
  return playerFieldsOf(draft.ctx.styles, {
    type: clip.kind === 'scene' ? clip.scene : clip.type,
    styleId: clip.styleId,
    options: clip.options,
  });
}

/** What an edit is called after the clips it changes. */
function subject(clips: readonly PlayerClip[]): string {
  return clips.length === 1 ? clipName(clips[0]!) : `${clips.length} clips`;
}

/** Sets `player` on `clip`, or takes it off when it holds nothing. */
function store(clip: PlayerClip, player: PlayerOverrides): void {
  if (Object.keys(player).length === 0) delete clip.player;
  else clip.player = player;
}

/**
 * Sets one field on the clips listed whose style shows it; a clip whose style does not is left as
 * it is. Refuses when none of them shows it, or the value is not one the field takes.
 */
export function setPlayer(draft: Draft, edit: SetPlayer): Outcome {
  if (!PLAYER_FIELDS.includes(edit.field)) refuse(`There is no player value ${edit.field}`);
  const problem = firstProblem(() =>
    checkPlayerOverrides({ [edit.field]: edit.value }, edit.field),
  );
  if (problem !== null) refuse(`Not a valid value: ${problem}`);
  const clips = listed(draft, edit.clips).map((id) => playerClipOf(draft, id));
  const shown = clips.filter((clip) => fieldsOf(draft, clip).includes(edit.field));
  if (shown.length === 0) refuse(`${subject(clips)} does not show a ${LABELS[edit.field]}`);
  for (const clip of shown) {
    touch(draft, clip.id);
    store(clip, { ...copyData(clip.player ?? {}), [edit.field]: copyData(edit.value) });
  }
  return { label: `Player ${LABELS[edit.field]} of ${subject(shown)}` };
}

/**
 * Sets the picture of each clip listed to the value given for it, on the clips whose style shows
 * the field; a clip whose style does not is left as it is. Refuses when none of them shows it, or
 * a value is not one the field takes.
 */
export function setPlayerPictures(draft: Draft, edit: SetPlayerPictures): Outcome {
  const { field } = edit;
  if (field !== 'avatar' && field !== 'cover') refuse(`There is no picture ${field}`);
  for (const { value } of edit.pictures) {
    const problem = firstProblem(() => checkPlayerOverrides({ [field]: value }, field));
    if (problem !== null) refuse(`Not a valid value: ${problem}`);
  }
  const values = new Map(edit.pictures.map(({ clip, value }) => [clip, value]));
  const clips = listed(draft, [...values.keys()]).map((id) => playerClipOf(draft, id));
  const shown = clips.filter((clip) => fieldsOf(draft, clip).includes(field));
  if (shown.length === 0) refuse(`${subject(clips)} does not show a ${LABELS[field]}`);
  for (const clip of shown) {
    touch(draft, clip.id);
    store(clip, { ...copyData(clip.player ?? {}), [field]: copyData(values.get(clip.id)!) });
  }
  return { label: `Player ${LABELS[field]} of ${subject(shown)}` };
}

/**
 * Puts player values back to the data's on the clips listed: the `fields` given, else every one.
 * Refuses when none of the clips has a value of its own to put back.
 */
export function resetPlayer(draft: Draft, edit: ResetPlayer): Outcome {
  const clips = listed(draft, edit.clips).map((id) => playerClipOf(draft, id));
  const fields = edit.fields ?? PLAYER_FIELDS;
  const own = clips.filter((clip) => overriddenFields(clip.player).some((f) => fields.includes(f)));
  if (own.length === 0) refuse(`${subject(clips)} has no player value of its own`);
  for (const clip of own) {
    touch(draft, clip.id);
    const kept = copyData(clip.player ?? {}) as Record<string, unknown>;
    for (const field of fields) delete kept[field];
    store(clip, kept as PlayerOverrides);
  }
  return { label: `Player values of ${subject(own)} back to the data` };
}
