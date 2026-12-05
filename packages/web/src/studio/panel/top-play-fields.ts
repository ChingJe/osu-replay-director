/**
 * What a best score of a results card has to type: its beatmap, difficulty, cover, grade, mods,
 * accuracy, combo, pp and date, the same nine for every score, each with the value the score
 * started with until one is typed, and the edits that write them (the Top plays list is the one
 * list of scores `score-list.ts` makes). Which of the nine a card can type is up to its style
 * (`topPlayFieldsOf`): the cards of the application draw no difficulty, accuracy or combo.
 */

import {
  ROW_GRADES,
  TOP_PLAYS_LIMITS,
  TOP_PLAY_VALUE_FIELDS,
  addedTopPlayOfPlay,
  topPlayFieldsOf,
} from '@ord/core';
import type { SceneData, ShownTopPlay, TopPlayEntry } from '@ord/core';
import { styledLookKey } from '@ord/core/edit';
import type { SceneClip, TimelineEdit } from '@ord/core/edit';
import { framedSites } from '../../render/pack/framed-sites.ts';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import { pictureControl } from '../../ui/player-controls.ts';
import { NUMBER_KINDS, wholeNumber } from '../../ui/player-numbers.ts';
import type { NumberKind } from '../../ui/player-numbers.ts';
import { DAY_FORMAT, dayText, parseDay, parseMods, sameDay } from './row-field-rules.ts';
import type { ListChange, ListField, ListView, ScoreListKind, Target } from './score-list.ts';

/** One results card of the selection and the best scores it lists. */
export interface TopPlaysView extends ListView<ShownTopPlay> {
  readonly clip: SceneClip;
  readonly entries: readonly TopPlayEntry[];
  /** Where this play stands and how it is worked out, for this card. */
  readonly data: SceneData | null;
}

/** A field of a best score that holds a value to type. */
type FieldKey = (typeof TOP_PLAY_VALUE_FIELDS)[number];
type TextField = NonNullable<ListField<ShownTopPlay>['text']>;

/** The frame a cover is framed in while the card draws it nowhere: that of a beatmap's cover in a list. */
const COVER_FRAME = { w: 16, h: 9 } as const;

function numberField(kind: NumberKind, of: (row: ShownTopPlay) => number | null): TextField {
  return {
    maxLength: 16,
    format: (value) => kind.format(Number(value)),
    parse: (raw) => kind.parse(raw) ?? undefined,
    of,
    number: true,
  };
}

/** How each field typed as text is typed. */
const TEXTS: Readonly<Record<Exclude<FieldKey, 'cover' | 'grade'>, TextField>> = {
  title: {
    maxLength: TOP_PLAYS_LIMITS.title,
    format: String,
    parse: (raw) => raw,
    of: (row) => row.title,
    number: false,
  },
  version: {
    maxLength: TOP_PLAYS_LIMITS.version,
    format: String,
    parse: (raw) => raw,
    of: (row) => row.version,
    number: false,
  },
  mods: {
    maxLength: 16,
    format: (value) => (value === '' ? 'none' : String(value)),
    parse: parseMods,
    // `NM` is the card's word for none: nothing to type.
    of: (row) => row.mods.filter((mod) => mod !== 'NM').join(''),
    number: true,
  },
  accuracy: numberField(NUMBER_KINDS.accuracy!, (row) => row.accuracy),
  combo: numberField(wholeNumber(TOP_PLAYS_LIMITS.combo, false), (row) => row.maxCombo),
  pp: numberField(NUMBER_KINDS.pp!, (row) => row.pp),
  date: {
    maxLength: DAY_FORMAT.length,
    format: (value) => dayText(Number(value)),
    parse: (raw) => parseDay(raw, TOP_PLAYS_LIMITS.date),
    of: (row) => row.endedAt,
    number: true,
    none: DAY_FORMAT,
    // The day is what is typed and what the card counts from: the hour a score was set at is not.
    same: (typed, started) => sameDay(Number(typed), Number(started)),
  },
};

const LABELS: Readonly<Record<FieldKey, string>> = {
  title: 'Beatmap',
  version: 'Difficulty',
  cover: 'Cover',
  grade: 'Grade',
  mods: 'Mods',
  accuracy: 'Accuracy',
  combo: 'Combo',
  pp: 'pp',
  date: 'Date',
};

/** The fields of a score, as the list types them, in the order a score's values are listed. */
const SCORE_FIELDS: readonly ListField<ShownTopPlay>[] = TOP_PLAY_VALUE_FIELDS.map((key) => {
  const field = { key, label: LABELS[key] };
  if (key === 'cover') return field;
  if (key === 'grade') return { ...field, choice: { options: ROW_GRADES, of: gradeOf } };
  return { ...field, text: TEXTS[key] };
});

function gradeOf(row: ShownTopPlay): string {
  return row.grade;
}

/** The frame the card puts the cover `sha256` in now (its size in any unit); undefined when it draws none. */
function drawnFrameOf(clip: SceneClip, sha256: string): { w: number; h: number } | undefined {
  const site = framedSites(styledLookKey(clip)).find((entry) => entry.sha256 === sha256);
  return site === undefined ? undefined : { w: site.width, h: site.height };
}

/** The cover field of the selected scores: the picture's control and its framing. */
function coverField(
  ctx: Parameters<ScoreListKind<ShownTopPlay, TopPlaysView>['picture']>[0],
  _field: ListField<ShownTopPlay>,
  targets: readonly Target<ShownTopPlay, TopPlaysView>[],
  change: ListChange,
  off: boolean,
): { control: HTMLElement; below: HTMLElement | null } {
  const shown = targets.map((target) => target.entry.row.cover);
  const mixed = shown.some((value) => JSON.stringify(value) !== JSON.stringify(shown[0]));
  const own = shown[0];
  const built = pictureControl({
    field: 'cover',
    frameSize:
      own?.asset == null
        ? COVER_FRAME
        : (drawnFrameOf(targets[0]!.view.clip, own.asset.sha256) ?? COVER_FRAME),
    value: mixed ? 'mixed' : own,
    files: ctx.files,
    framing: targets.length === 1 && !off,
    // A score of the user's own has no cover of the website.
    dataLabel: targets.every((target) => target.entry.origin === 'added') ? 'None' : 'Website',
    toast: (message) => ctx.state.say(message),
    choose: (asset) => change({ cover: { asset, frame: { x: 0, y: 0, scale: 1 } } }, []),
    none: () => change({ cover: { asset: null, frame: { x: 0, y: 0, scale: 1 } } }, []),
    frame: (frame) => {
      if (own?.asset != null) change({ cover: { asset: own.asset, frame } }, []);
    },
  });
  return { control: built.control, below: built.framing };
}

/** What the Top plays list says of itself and how it edits a results card. */
export const TOP_PLAYS_KIND: ScoreListKind<ShownTopPlay, TopPlaysView> = {
  name: 'topPlays',
  field: 'top',
  studio: 'top-plays',
  title: 'Top plays',
  noun: { one: 'score', many: 'scores' },
  fields: SCORE_FIELDS,
  tips: {
    section:
      'The player’s best scores the card lists, this play among them. Untick one to leave it off; select one (Ctrl or Shift for more) to change it. These scores belong to this card; a layout preset does not keep them.',
    several:
      'The best scores of the selected cards; a score of the website is the same score in each. A change is written to the cards that list it.',
    fields:
      'What this score shows on the card. A typed value wins over the value the score started with.',
    fieldsSeveral: (scores, clips) =>
      `One edit sets the value in each of the ${scores} selected scores (on ${clips} cards).`,
  },
  resetTips: {
    changed: 'Back to the website’s best scores: every tick, typed value and added score',
    clean: 'Every score is the website’s',
  },
  nameOf: (row) => row.title ?? 'A score',
  typed: (view, entry, field) =>
    (view.clip.topPlays?.edits[entry.id] as Record<string, unknown> | undefined)?.[field],
  typable: (view) => topPlayFieldsOf(currentStyles(), view.clip.styleId),
  changed: (view) => view.clip.topPlays !== undefined,
  edit: {
    set: (changes) =>
      ({
        op: 'setTopPlays',
        changes: changes.map((change) => ({
          clip: change.clip,
          row: change.row,
          ...(change.set === undefined ? {} : { set: change.set }),
          ...(change.reset === undefined ? {} : { reset: [...change.reset] }),
        })),
      }) as TimelineEdit,
    add: (_ctx, views) => {
      // The play is the same for every card: its values are read from the first.
      const data = views[0]?.data ?? null;
      if (data === null) return null;
      const clips = views.map((view) => view.clip.id);
      return (id) => ({ op: 'addTopPlays', clips, play: addedTopPlayOfPlay(id, data) });
    },
    remove: (clips, rows) => ({ op: 'removeTopPlays', clips: [...clips], rows: [...rows] }),
    reset: (clips) => ({ op: 'resetTopPlays', clips: [...clips] }),
  },
  picture: coverField,
};
