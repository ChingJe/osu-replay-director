/** Changing the player values of element and card clips: what a clip shows of the player in place of the replay's and the osu! website's. */

import {
  OWN_ONLY_MARKS,
  PLAYER_FIELDS,
  checkPlayerOverrides,
} from '../../styles/player-overrides.ts';
import type { PlayerField } from '../../styles/player-overrides.ts';
import { playerFieldsOf } from '../../scenes/stored-options.ts';
import { FILLED_PLAYER_FIELDS } from '../../scenes/player-fill.ts';
import type { OtherPlay } from '../edit-timeline.ts';
import { refuse } from './draft.ts';
import type { Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';
import { replaceOwnValues, resetOwnValues, setOwnValues } from './own-values.ts';
import type { OwnValuesKind } from './own-values.ts';
import type { TimelineEdit } from './timeline-edit.ts';

type SetPlayer = Extract<TimelineEdit, { op: 'setPlayer' }>;
type SetPlayerPictures = Extract<TimelineEdit, { op: 'setPlayerPictures' }>;
type FillPlayer = Extract<TimelineEdit, { op: 'fillPlayer' }>;
type ResetPlayer = Extract<TimelineEdit, { op: 'resetPlayer' }>;

const PLAYER: OwnValuesKind<PlayerField> = {
  key: 'player',
  name: 'player',
  fields: PLAYER_FIELDS,
  labels: {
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
  },
  marks: OWN_ONLY_MARKS,
  check: checkPlayerOverrides,
  shownBy: playerFieldsOf,
};
const SECOND_PLAYER: OwnValuesKind<PlayerField> = { ...PLAYER, key: 'secondPlayer' };

const valuesOf = ({ play }: { readonly play?: OtherPlay }): OwnValuesKind<PlayerField> =>
  play === undefined ? PLAYER : SECOND_PLAYER;

export function setPlayer(draft: Draft, edit: SetPlayer): Outcome {
  const values = new Map(edit.clips.map((clip) => [clip, edit.value]));
  const changed = setOwnValues(draft, valuesOf(edit), edit.field, values);
  return { label: `Player ${PLAYER.labels[edit.field]} of ${changed}` };
}

export function setPlayerPictures(draft: Draft, edit: SetPlayerPictures): Outcome {
  const { field } = edit;
  if (field !== 'avatar' && field !== 'cover') refuse(`There is no picture ${field}`);
  const values = new Map(edit.pictures.map(({ clip, value }) => [clip, value]));
  const changed = setOwnValues(draft, valuesOf(edit), field, values);
  return { label: `Player ${PLAYER.labels[field]} of ${changed}` };
}

export function fillPlayer(draft: Draft, edit: FillPlayer): Outcome {
  const values = { ...edit.player };
  const filled = replaceOwnValues(draft, valuesOf(edit), edit.clips, FILLED_PLAYER_FIELDS, values);
  return { label: `Player filled in on ${filled}` };
}

export function resetPlayer(draft: Draft, edit: ResetPlayer): Outcome {
  const changed = resetOwnValues(draft, valuesOf(edit), edit.clips, edit.fields ?? PLAYER_FIELDS);
  return { label: `Player values of ${changed} back to the data` };
}
