/**
 * The inspector's "Top plays" section of a results card: the player's best scores the card lists,
 * each with a tick to leave it off or list it again, the values typed for a score and the scores
 * the card added. They are stored on the clip (`TopPlays`): editing one card changes no other. It
 * is the same list as a leaderboard's Rows (`score-list.ts`): select a score (Ctrl and Shift for
 * more) and its fields are under the list; this play is among the scores by its pp, always
 * listed, and the pp gain the card shows is worked out from what the card lists.
 */

import {
  TOP_PLAYS_LIMITS,
  sceneDataForCard,
  shownTopPlays,
  topPlayEntries,
  topPlayRank,
} from '@ord/core';
import type { RowId, SceneData, ShownTopPlay, TopPlayEntry } from '@ord/core';
import type { TimelineEdit, SceneClip } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { NUMBER_KINDS } from '../../ui/player-numbers.ts';
import type { PanelContext } from './context.ts';
import { nextSelection } from './row-selection.ts';
import { withLive } from './rows-list-cache.ts';
import { listHeading, scoreFields, tickBox, unionRows } from './score-list.ts';
import type { ListField, ListView, ScoreListKind, UnionRow as ListUnionRow } from './score-list.ts';
import { parseMods } from './row-field-rules.ts';

/** One results card of the selection and the best scores it lists. */
export interface TopPlaysView extends ListView<ShownTopPlay> {
  readonly clip: SceneClip;
  readonly entries: readonly TopPlayEntry[];
  /** Where this play stands and how it is worked out, for this card. */
  readonly data: SceneData | null;
}

type TopUnionRow = ListUnionRow<ShownTopPlay, TopPlaysView>;

/** What the values of a score are typed as. */
const PP = NUMBER_KINDS.pp!;
const ACCURACY = NUMBER_KINDS.accuracy!;

/** The fields of a score, as the list types them. */
const SCORE_FIELDS: readonly ListField<ShownTopPlay>[] = [
  {
    key: 'title',
    label: 'Beatmap',
    text: {
      maxLength: TOP_PLAYS_LIMITS.title,
      format: String,
      parse: (raw) => raw,
      of: (row) => row.title,
      number: false,
    },
  },
  {
    key: 'mods',
    label: 'Mods',
    text: {
      maxLength: 16,
      format: (value) => (value === '' ? 'none' : String(value)),
      parse: parseMods,
      // `NM` is the card's word for none: nothing to type.
      of: (row) => row.mods.filter((mod) => mod !== 'NM').join(''),
      number: true,
    },
  },
  {
    key: 'accuracy',
    label: 'Accuracy',
    text: {
      maxLength: 16,
      format: (value) => ACCURACY.format(Number(value)),
      parse: (raw) => ACCURACY.parse(raw) ?? undefined,
      of: (row) => row.accuracy,
      number: true,
    },
  },
  {
    key: 'pp',
    label: 'pp',
    text: {
      maxLength: 16,
      format: (value) => PP.format(Number(value)),
      parse: (raw) => PP.parse(raw) ?? undefined,
      of: (row) => row.pp,
      number: true,
    },
  },
];

/** What a score added with the plus button starts with. */
const NEW_SCORE = { title: 'New score', mods: '', accuracy: 0.98, pp: 300 } as const;

/** A name for a score the user adds: unique among the scores of a card. */
function newScoreName(): string {
  return `n${Math.random().toString(36).slice(2, 10)}`;
}

/** What the Top plays list says of itself and how it edits a results card. */
const TOP_PLAYS_KIND: ScoreListKind<ShownTopPlay, TopPlaysView> = {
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
    fields: 'What this score shows on the card. A typed value wins over the score’s own.',
    fieldsSeveral: (scores, clips) =>
      `One edit sets the value in each of the ${scores} selected scores (on ${clips} cards).`,
  },
  resetTips: {
    changed: 'Back to the website’s best scores: every tick, typed value and added score',
    clean: 'Every score is the website’s',
  },
  nameOf: (row) => row.title ?? 'A score',
  // A score of the user's own has no source to follow: its field holds the value typed for it,
  // else the one it was added with.
  typed: (view, entry, field) => {
    const own = view.clip.topPlays;
    const typed = (own?.edits[entry.id] as Record<string, unknown> | undefined)?.[field];
    if (typed !== undefined || entry.origin !== 'added') return typed;
    const score = own?.added.find((added) => `a:${added.id}` === entry.id);
    return (score as unknown as Record<string, unknown> | undefined)?.[field];
  },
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
    add: (clips) => {
      const id = newScoreName();
      return {
        edit: { op: 'addTopPlays', clips: [...clips], play: { id, ...NEW_SCORE } },
        id: `a:${id}`,
      };
    },
    remove: (clips, rows) => ({ op: 'removeTopPlays', clips: [...clips], rows: [...rows] }),
    reset: (clips) => ({ op: 'resetTopPlays', clips: [...clips] }),
  },
};

/** The class of the element that holds the Top plays section (it takes no room of its own). */
const TOP_PLAYS_HOST = 'studio-top-plays-host';

/** The results cards among `clips` with the best scores each lists now. */
function viewsOf(ctx: PanelContext, clips: readonly { kind: string }[]): TopPlaysView[] {
  return clips
    .filter(
      (clip): clip is SceneClip => clip.kind === 'scene' && (clip as SceneClip).scene === 'results',
    )
    .map((clip) => {
      const data =
        ctx.sceneData === null
          ? null
          : sceneDataForCard(ctx.sceneData, { player: clip.player, topPlays: clip.topPlays });
      return { clip, data, entries: data === null ? [] : topPlayEntries(data) };
    });
}

/** The value a score is ordered by, as the list prints it. */
function ppText(pp: number | null): string {
  return pp === null ? '—' : pp.toFixed(1);
}

/** What a score's tooltip says of where it comes from. */
function scoreTip(entry: TopPlayEntry): string {
  const note =
    entry.origin === 'added'
      ? 'A score you added.'
      : 'One of the player’s best scores on the website.';
  return entry.edited ? `${note} Edited.` : note;
}

/** One line of the list. */
function listRow(
  ctx: PanelContext,
  row: TopUnionRow,
  place: string,
  selected: boolean,
  pick: (id: RowId, event: MouseEvent) => void,
): HTMLElement {
  const { entry: first } = row.per[0]!;
  const shown = row.per.map(({ entry }) => entry.shown);
  const mixed = shown.some((value) => value !== shown[0]);
  const off = !mixed && !shown[0];
  // The tick was changed from what the score is without any change: a bullet before the place.
  const ticked = row.per.some(({ entry }) => entry.shown !== entry.automatic);
  const line = el(
    'div',
    {
      class: `studio-rows__row studio-rows__row--top${off ? ' is-off' : ''}${selected ? ' is-selected' : ''}${
        row.per.some(({ entry }) => entry.edited) ? ' is-edited' : ''
      }${ticked ? ' is-ticked' : ''}`,
      attrs: { 'data-row': row.id },
    },
    [
      tickBox(ctx, TOP_PLAYS_KIND, row),
      el('span', { class: 'studio-rows__place', text: place }),
      el('span', { class: 'studio-rows__name', text: first.row.title ?? 'A score' }),
      el('span', {
        class: 'studio-rows__origin',
        text: first.row.mods.filter((mod) => mod !== 'NM').join('') || 'NM',
      }),
      el('span', { class: 'studio-rows__value', text: ppText(first.row.pp) }),
    ],
  );
  line.dataset.tip = scoreTip(first);
  line.addEventListener('click', (event) => pick(row.id, event));
  return line;
}

/**
 * This play's own line: always listed (its tick is on and cannot be changed), with the place its
 * pp gives it among the card's scores. It cannot be selected: it is the play.
 */
function liveLine(place: number | null, pp: number | null): HTMLElement {
  const box = el('input', {
    attrs: { type: 'checkbox', 'aria-label': 'List this play', 'data-field': 'top-shown-live' },
  });
  box.checked = true;
  box.disabled = true;
  const line = el(
    'div',
    { class: 'studio-rows__row studio-rows__row--top is-live', attrs: { 'data-row': 'live' } },
    [
      box,
      el('span', { class: 'studio-rows__place', text: place === null ? '' : String(place) }),
      el('span', { class: 'studio-rows__name', text: 'This play' }),
      el('span', { class: 'studio-rows__origin', text: 'play' }),
      el('span', { class: 'studio-rows__value', text: ppText(pp) }),
    ],
  );
  line.dataset.tip = 'This play. Always listed, in the place its pp gives it.';
  return line;
}

/**
 * The Top plays section of the results cards among `clips`, in an element that takes no room of
 * its own (`TOP_PLAYS_HOST`); nothing when there is none.
 */
export function clipTopPlayRows(
  ctx: PanelContext,
  clips: readonly { kind: string }[],
): HTMLElement[] {
  const rows = drawTopPlays(ctx, clips);
  if (rows.length === 0) return [];
  return [el('div', { class: TOP_PLAYS_HOST }, rows)];
}

/** The lines of the Top plays section for `clips`; none for no results card. */
function drawTopPlays(ctx: PanelContext, clips: readonly { kind: string }[]): HTMLElement[] {
  const views = viewsOf(ctx, clips);
  if (views.length === 0) return [];
  const rows: TopUnionRow[] = unionRows(views);
  const selected = ctx.rowSelection
    .rowsFor(ctx.state.selected.clips)
    .filter((id) => rows.some((r) => r.id === id));
  const pick = (id: RowId, event: MouseEvent): void => {
    ctx.rowSelection.set(
      ctx.state.selected.clips,
      nextSelection(
        rows.map((row) => row.id),
        selected,
        id,
        event,
      ),
    );
  };
  const several = views.length > 1;
  const first = views[0]!;
  // The places are the ones the card draws (one rule): this play's place and the rank of each score.
  const shownTop = first.data === null ? null : shownTopPlays(first.data);
  const ranks = new Map<RowId, number>();
  shownTop?.rows.forEach((row, at) => {
    ranks.set(row.id, topPlayRank(at, shownTop.index) + 1);
  });
  const live = several || shownTop === null ? null : shownTop.index;
  const livePlace = live === null ? null : live + 1;
  const list = ctx.rowsList.get(
    [
      // The data of a card with changes is made anew on each draw: the shared data stands for it.
      ...views.flatMap((view) => [view.clip, view.clip.player, view.clip.topPlays]),
      ctx.sceneData,
      selected.join(','),
    ],
    () => {
      const lines = rows.map((row) =>
        listRow(
          ctx,
          row,
          several ? '' : (ranks.get(row.id)?.toString() ?? '–'),
          selected.includes(row.id),
          pick,
        ),
      );
      const own = liveLine(livePlace, first.data === null ? null : first.data.play.pp);
      return el(
        'div',
        {
          class: 'studio-rows',
          attrs: { 'data-prop': 'topPlays:shown', 'data-studio': 'top-plays-list' },
        },
        [
          ...withLive(
            rows.map((row) => row.per[0]!.entry),
            lines,
            own,
            livePlace,
          ),
          ...(rows.length === 0
            ? [el('div', { class: 'studio-rows__none', text: 'No scores' })]
            : []),
        ],
      );
    },
    'topPlays',
  );
  const listed = rows.filter((row) => row.per[0]!.entry.shown).length;
  const foot = el('div', { class: 'studio-rows__foot' }, [
    el('span', {
      text: several ? `${views.length} cards` : `${listed} of ${rows.length} listed`,
    }),
    el('span', { text: 'pp' }),
  ]);
  const section: HTMLElement[] = [
    listHeading(
      ctx,
      TOP_PLAYS_KIND,
      views,
      several ? TOP_PLAYS_KIND.tips.several : TOP_PLAYS_KIND.tips.section,
    ),
    list,
    foot,
  ];
  if (selected.length > 0) {
    section.push(
      ...scoreFields(
        ctx,
        TOP_PLAYS_KIND,
        rows.filter((row) => selected.includes(row.id)),
        rows,
      ),
    );
  }
  return section;
}
