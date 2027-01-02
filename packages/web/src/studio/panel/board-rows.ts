/**
 * The inspector's "Rows" section of a leaderboard clip: the scores it lists, each with a tick to
 * leave it off or list it again, the values typed for a row and the rows the clip added. They are
 * stored on the clip (`BoardRows`): editing one leaderboard changes no other. Select a row (Ctrl
 * and Shift for more, or click it on the monitor) and its fields are under the list. With several
 * leaderboards selected the list holds the rows of all of them (a score of the website is one row
 * in each) and a change is written to the leaderboards that list the row.
 */

import { isRowOfPlayer } from '@ord/core';
import type { BoardQuery, BoardRowEntry, LeaderboardRow, RowId } from '@ord/core';
import { playOf, shapeOf } from '@ord/core/edit';
import type { EditTimeline, ElementClip } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { assetPictureUrl } from '../../thumbnail/pictures.ts';
import type { PanelContext } from './context.ts';
import { listDeps, withLive } from './rows-list-cache.ts';
import { websitePlayerOf } from '../../render/pack/leaderboard-items.ts';
import { drawnRowsKey } from '../../render/pack/board-row-sites.ts';
import type { DrawnRow } from '../../render/pack/board-row-sites.ts';
import { elementClipOf } from '../timeline/key-model.ts';
import { ROWS_KIND, boardQueryOfClip } from './board-row-fields.ts';
import { scoreFields } from './score-fields.ts';
import { listHeading, rowCells, selectableLines, tickBox, unionRows } from './score-list.ts';
import type { UnionRow as ListUnionRow } from './score-list.ts';

/** One leaderboard clip of the selection and the rows its board lists. */
export interface BoardView {
  readonly clip: ElementClip;
  readonly query: BoardQuery;
  /**
   * The order the board is in fact ranked by: the one the clip asks for, or the score where the
   * scores have no pp to rank by. It decides which value of a row always can be typed.
   */
  readonly order: BoardQuery['order'];
  readonly entries: readonly BoardRowEntry[];
}

/** One row of the list: its entry in each leaderboard that lists it. */
export type UnionRow = ListUnionRow<LeaderboardRow, BoardView>;

/** The text of a row's value in the board's order. */
function valueText(entry: BoardRowEntry, order: BoardQuery['order']): string {
  const { row } = entry;
  if (order === 'pp') return row.pp === null ? '—' : row.pp.toFixed(1);
  return row.total === null ? '—' : String(row.total);
}

/** What a row's tooltip says of where it comes from. */
function rowTip(entry: BoardRowEntry): string {
  const note =
    entry.origin === 'replay'
      ? 'Your score on the website that is this replay: it is listed once, as the replay’s row. Tick it to list it as well.'
      : entry.origin === 'added'
        ? 'A row you added. Its starting values are the ones it was added with.'
        : entry.origin === 'local'
          ? 'A replay of your library: what its file says. One of the player follows the Player values of this clip unless typed here.'
          : 'A score of the website. A score of the player follows the Player values of this clip unless typed here.';
  return entry.edited ? `${note} Edited.` : note;
}

/** What a row's origin column says: where its score comes from. */
function originText(entry: BoardRowEntry): string {
  if (entry.origin === 'local') return entry.replaySource ?? 'local';
  return entry.origin === 'replay' || entry.origin === 'added' ? entry.origin : 'website';
}

/** The leaderboards among `clips` with the rows their boards list now. */
function viewsOf(ctx: PanelContext, clips: readonly ElementClip[]): BoardView[] {
  const shape = shapeOf(ctx.state.timeline);
  return clips
    .filter((clip) => clip.type === 'leaderboard')
    .map((clip) => {
      const query = boardQueryOfClip(clip, shape);
      return {
        clip,
        query,
        order: ctx.boardOrder(query, playOf(clip)) ?? query.order,
        entries: ctx.boardRows(query, playOf(clip)) ?? [],
      };
    });
}

/**
 * The picture a row shows: what was typed for it, else the clip's Player picture for a row of the
 * player (the play's own and the player's other scores), else the website's picture of the
 * player of the score; null when it has none.
 */
function pictureOf(ctx: PanelContext, view: BoardView, entry: BoardRowEntry | null): string | null {
  const { rowPictures } = ctx;
  const typed = entry?.row.typed?.avatar;
  if (typed !== undefined) return typed.asset === null ? null : assetPictureUrl(typed.asset.sha256);
  const own = view.clip.player?.avatar;
  if (own !== undefined && (entry === null || isRowOfPlayer(entry.row, rowPictures.play)))
    return own.asset === null ? null : assetPictureUrl(own.asset.sha256);
  return rowPictures.avatarUrl(
    entry === null ? rowPictures.play.userId : websitePlayerOf(entry.row, rowPictures.play),
  );
}

/** The name a row shows, by the same rule as its picture. */
function nameOf(ctx: PanelContext, view: BoardView, { row }: BoardRowEntry): string {
  const own = view.clip.player?.name;
  const follows = row.typed?.name !== true && isRowOfPlayer(row, ctx.rowPictures.play);
  return follows && own !== undefined ? own : row.username;
}

/** A row's picture, small: an empty box for a row with none. */
function picture(url: string | null): HTMLElement {
  const cell = el('span', { class: 'studio-rows__pic' });
  if (url !== null) {
    cell.append(el('img', { attrs: { src: url, alt: '', draggable: 'false' } }));
  }
  return cell;
}

/** The place a row has, as the list prints it: none for rows of several leaderboards. */
function placeText(place: number | null | undefined, several: boolean): string {
  if (several) return '';
  return place === null || place === undefined ? '–' : String(place);
}

/** One line of the list. */
function listRow(
  ctx: PanelContext,
  row: UnionRow,
  place: string,
  selected: boolean,
  order: BoardQuery['order'],
): HTMLElement {
  const { entry: first, view } = row.per[0]!;
  const shown = row.per.map(({ entry }) => entry.shown);
  const mixed = shown.some((value) => value !== shown[0]);
  const off = !mixed && !shown[0];
  // The tick was changed from what the score is without any change: a bullet before the place.
  const ticked = row.per.some(({ entry }) => entry.shown !== entry.automatic);
  const name = el('span', { class: 'studio-rows__name', text: nameOf(ctx, view, first) }, [
    first.origin === 'replay' ? el('i', { text: '= replay' }) : null,
  ]);
  const line = el(
    'div',
    {
      class: `studio-rows__row${off ? ' is-off' : ''}${selected ? ' is-selected' : ''}${
        row.per.some(({ entry }) => entry.edited) ? ' is-edited' : ''
      }${ticked ? ' is-ticked' : ''}`,
      attrs: { 'data-row': row.id, 'data-focus-key': row.id },
    },
    rowCells(
      tickBox(ctx, ROWS_KIND, row),
      el('span', { class: 'studio-rows__place', text: place }),
      picture(pictureOf(ctx, view, first)),
      name,
      el('span', {
        class: 'studio-rows__origin',
        text: originText(first),
      }),
      el('span', { class: 'studio-rows__value', text: valueText(first, order) }),
    ),
  );
  line.dataset.tip = rowTip(first);
  return line;
}

/** The text of a value in the board's order, as the list prints it. */
function figure(value: number | null, order: BoardQuery['order']): string {
  if (value === null) return '—';
  return order === 'pp' ? value.toFixed(1) : String(Math.round(value));
}

/** The replay's own row as the style draws it now (null when it draws no board). */
function liveOf(drawn: readonly DrawnRow[] | null): DrawnRow | null {
  return drawn?.find((row) => row.live) ?? null;
}

/**
 * The replay's own row: always listed (it is the play, so its tick is on and cannot be changed),
 * with the place and the value the style draws for it at the playhead; its name and picture are
 * the clip's Player values. It cannot be selected: its score, accuracy and combo are the play's.
 */
function liveLine(
  ctx: PanelContext,
  views: readonly BoardView[],
  live: DrawnRow | null,
  order: BoardQuery['order'],
): HTMLElement {
  const first = views[0]!;
  const name = (views.length === 1 ? first.clip.player?.name : undefined) ?? live?.name;
  const box = el('input', {
    attrs: { type: 'checkbox', 'aria-label': 'List this replay', 'data-field': 'row-shown-live' },
  });
  box.checked = true;
  box.disabled = true;
  const line = el(
    'div',
    {
      class: 'studio-rows__row is-live',
      attrs: { role: 'row', 'data-row': 'live', 'data-focus-key': 'live' },
    },
    rowCells(
      box,
      el('span', { class: 'studio-rows__place', text: placeText(live?.rank, views.length > 1) }),
      picture(pictureOf(ctx, first, null)),
      el('span', {
        class: 'studio-rows__name',
        text: name === undefined || name === '' ? 'This replay' : name,
      }),
      el('span', { class: 'studio-rows__origin', text: 'replay' }),
      el('span', { class: 'studio-rows__value', text: figure(live?.value ?? null, order) }),
    ),
  );
  line.dataset.tip =
    'This replay. Always listed, in the place its value gives. Its name and picture are this clip’s Player values.';
  return line;
}

/** The class of the element that holds the Rows section (the inspector draws it again on its own). */
export const ROWS_HOST = 'studio-rows-host';

/**
 * The Rows section of the leaderboards among `clips`, in an element that takes no room of its own
 * (`ROWS_HOST`); nothing when there is none. The scores of a leaderboard arrive while the
 * inspector stays as it is (other controls of it hold what is being set up): the section is drawn
 * again alone for them (`drawRows`).
 */
export function clipRowRows(ctx: PanelContext, clips: readonly ElementClip[]): HTMLElement[] {
  const rows = drawRows(ctx, clips);
  if (rows.length === 0) return [];
  const host = el('div', { class: ROWS_HOST }, rows);
  host.dataset.clips = clips.map((clip) => clip.id).join(',');
  return [host];
}

/**
 * What the Rows section of the clips `ids` (in the order its element lists them) reads of the
 * board drawn now, as one text (see `drawnRowsKey`): the places of its list are those of the first
 * leaderboard among the clips, whichever clip was selected last. Null when there is no
 * leaderboard among them or it draws no board.
 */
export function listedBoardKey(
  timeline: EditTimeline,
  ids: readonly string[],
  drawn: (clip: Readonly<ElementClip>) => readonly DrawnRow[] | null,
): string | null {
  const board = ids
    .map((id) => elementClipOf(timeline, id))
    .find((clip) => clip?.type === 'leaderboard');
  return board === undefined ? null : drawnRowsKey(drawn(board));
}

/** The lines of the Rows section for `clips` (what `clipRowRows` holds); none for no leaderboard. */
export function drawRows(ctx: PanelContext, clips: readonly ElementClip[]): HTMLElement[] {
  const views = viewsOf(ctx, clips);
  if (views.length === 0) return [];
  const rows: UnionRow[] = unionRows(views);
  const order = views[0]!.order;
  const selected = ctx.rowSelection
    .rowsFor(ctx.state.selected.clips)
    .filter((id) => rows.some((r) => r.id === id));
  // The places are the ones the style draws (one rule); a clip drawn nowhere now has none.
  const several = views.length > 1;
  const drawn = ctx.drawnRows(views[0]!.clip);
  const ranks = new Map<RowId, number | null>();
  for (const row of drawn ?? []) if (row.id !== undefined) ranks.set(row.id, row.rank);
  // The replay's row has one place and value on each leaderboard: with several selected it is
  // listed last with neither (the places of the scores are blank then too).
  const live = several ? null : liveOf(drawn);
  const list = ctx.rowsList.get(listDeps(views, ctx, selected, live?.rank ?? null), () => {
    const lines = selectableLines(
      ctx,
      rows.map((row) => row.id),
      selected,
      (id, at) =>
        listRow(ctx, rows[at]!, placeText(ranks.get(id), several), selected.includes(id), order),
    );
    const own = liveLine(ctx, views, live, order);
    return el(
      'div',
      {
        class: 'studio-rows',
        attrs: {
          role: 'grid',
          'aria-label': ROWS_KIND.title,
          'aria-multiselectable': 'true',
          'data-prop': 'rows:shown',
          'data-focus-key': 'rows:shown',
          'data-studio': 'rows-list',
        },
      },
      [
        ...withLive(
          rows.map((row) => row.per[0]!.entry),
          lines,
          own,
          live?.rank ?? null,
        ),
        ...(rows.length === 0
          ? [el('div', { class: 'studio-rows__none', text: 'No scores' })]
          : []),
      ],
    );
  });
  // Its value moves with the play: the same list says it again.
  const liveValue = list.querySelector('[data-row="live"] .studio-rows__value');
  if (liveValue !== null) liveValue.textContent = figure(live?.value ?? null, order);
  const listed = rows.filter((row) => row.per[0]!.entry.shown).length;
  const foot = el('div', { class: 'studio-rows__foot' }, [
    el('span', {
      text:
        views.length > 1 ? `${views.length} leaderboards` : `${listed} of ${rows.length} listed`,
    }),
    el('span', { text: views.every((view) => view.order === order) ? order : 'Mixed' }),
  ]);
  const section: HTMLElement[] = [
    listHeading(
      ctx,
      ROWS_KIND,
      views,
      views.length > 1 ? ROWS_KIND.tips.several : ROWS_KIND.tips.section,
    ),
    list,
    foot,
  ];
  if (selected.length > 0) {
    section.push(
      ...scoreFields(
        ctx,
        ROWS_KIND,
        rows.filter((row) => selected.includes(row.id)),
        rows,
      ),
    );
  }
  return section;
}
