/** Changing the beatmap values of cards: what a card shows of the beatmap in place of the osu! website's. */

import { beatmapFieldsOf } from '../../scenes/stored-options.ts';
import { BEATMAP_FIELDS, checkBeatmapOverrides } from '../../styles/beatmap-overrides.ts';
import type { BeatmapField } from '../../styles/beatmap-overrides.ts';
import type { Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';
import { resetOwnValues, setOwnValues } from './own-values.ts';
import type { OwnValuesKind } from './own-values.ts';
import type { TimelineEdit } from './timeline-edit.ts';

const BEATMAP: OwnValuesKind<BeatmapField> = {
  key: 'beatmap',
  name: 'beatmap',
  fields: BEATMAP_FIELDS,
  labels: {
    status: 'status',
    favourites: 'number of favourites',
    playCount: 'play count',
    rankedDate: 'ranked date',
  },
  check: checkBeatmapOverrides,
  shownBy: beatmapFieldsOf,
};

export function setBeatmap(
  draft: Draft,
  edit: Extract<TimelineEdit, { op: 'setBeatmap' }>,
): Outcome {
  const values = new Map(edit.clips.map((clip) => [clip, edit.value]));
  return { label: `Beatmap values of ${setOwnValues(draft, BEATMAP, edit.field, values)}` };
}

export function resetBeatmap(
  draft: Draft,
  edit: Extract<TimelineEdit, { op: 'resetBeatmap' }>,
): Outcome {
  const changed = resetOwnValues(draft, BEATMAP, edit.clips, edit.fields);
  return { label: `Beatmap values of ${changed} back to the data` };
}
