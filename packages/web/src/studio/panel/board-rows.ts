/**
 * The inspector's "Rows" section of a leaderboard clip: the scores it lists, each with a tick to
 * leave it off or list it again, the values typed for a row and the rows the clip added. They are
 * stored on the clip (`BoardRows`): editing one leaderboard changes no other. Select a row (Ctrl
 * and Shift for more, or click it on the monitor) and its fields are under the list. With several
 * leaderboards selected the list holds the rows of all of them (a score of the website is one row
 * in each) and a change is written to the leaderboards that list the row.
 */

import { boardQueryOf } from '@ord/core';
import type { BoardQuery, BoardRowEntry, RowEdit, RowId } from '@ord/core';
import type { ElementClip, TimelineEdit } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import { assetPictureUrl } from '../../thumbnail/pictures.ts';
import { icon } from '../../ui/icons.ts';
import type { PanelContext } from './context.ts';
import { nextSelection } from './row-selection.ts';
import { listDeps, withLive } from './rows-list-cache.ts';
import type { DrawnRow } from '../../render/pack/board-row-sites.ts';
import { rowFields } from './board-row-fields.ts';
import { withTip } from './parts.ts';

/** One leaderboard clip of the selection and the rows its board lists. */
export interface BoardView {
  readonly clip: ElementClip;
  readonly query: BoardQuery;
  readonly entries: readonly BoardRowEntry[];
}

/** One row of the list: its entry in each leaderboard that lists it. */
export interface UnionRow {
  readonly id: RowId;
  readonly per: readonly { readonly view: BoardView; readonly entry: BoardRowEntry }[];
}

/** What the heading's buttons and the list say on hover. */
const TIPS = {
  section:
    'Untick a row to leave it off; select a row (Ctrl or Shift for more) to change what it shows. These rows belong to this leaderboard; a layout preset does not keep them.',
  several:
    'The rows of the selected leaderboards; a score of the website is the same row in each. A change is written to the leaderboards that list the row.',
} as const;

/** The values a row added with the plus button starts with. */
const NEW_ROW = {
  name: 'New player',
  score: 1_000_000,
  accuracy: 0.98,
  combo: 1000,
  mods: '',
  pp: 300,
} as const;

/** A name for a row the user adds: unique among the rows of a leaderboard. */
function newRowName(): string {
  return `n${Math.random().toString(36).slice(2, 10)}`;
}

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
        ? 'A row you added.'
        : entry.origin === 'local'
          ? 'A replay of your library: what its file says. It has no picture unless typed here.'
          : 'A score of the website. A score of the player follows the Player values of this clip unless typed here.';
  return entry.edited ? `${note} Edited.` : note;
}

/** What a row's origin column says: where its score comes from. */
function originText(entry: BoardRowEntry): string {
  if (entry.origin === 'local') return entry.replaySource ?? 'local';
  return entry.origin === 'replay' || entry.origin === 'added' ? entry.origin : 'website';
}

/** The rows of the leaderboards `views`, each once, in the order they are first listed. */
function unionRows(views: readonly BoardView[]): UnionRow[] {
  const found = new Map<RowId, { view: BoardView; entry: BoardRowEntry }[]>();
  for (const view of views) {
    for (const entry of view.entries) {
      const list = found.get(entry.id) ?? [];
      list.push({ view, entry });
      found.set(entry.id, list);
    }
  }
  return [...found].map(([id, per]) => ({ id, per }));
}

/** The leaderboards among `clips` with the rows their boards list now. */
function viewsOf(ctx: PanelContext, clips: readonly ElementClip[]): BoardView[] {
  return clips
    .filter((clip) => clip.type === 'leaderboard')
    .map((clip) => {
      const query = boardQueryOf(currentStyles(), {
        type: 'leaderboard',
        styleId: clip.styleId,
        options: clip.options,
        rows: clip.rows,
      });
      return { clip, query, entries: ctx.boardRows(query) ?? [] };
    });
}

/** A row's tick: it is listed, left off, or listed in some of the leaderboards. */
function tick(ctx: PanelContext, row: UnionRow): HTMLInputElement {
  const listed = row.per.map(({ entry }) => entry.shown);
  const box = el('input', {
    attrs: {
      type: 'checkbox',
      'aria-label': `List ${row.per[0]!.entry.row.username}`,
      'data-field': `row-shown-${row.id}`,
    },
  });
  box.checked = listed[0]!;
  box.indeterminate = listed.some((value) => value !== listed[0]);
  box.addEventListener('click', (event) => event.stopPropagation());
  box.addEventListener('change', () => {
    const changes = row.per.map(({ view, entry }) =>
      // Ticked as the row is without any change: nothing to keep.
      box.checked === entry.automatic
        ? { clip: view.clip.id, row: row.id, reset: ['shown' as const] }
        : { clip: view.clip.id, row: row.id, set: { shown: box.checked } as Partial<RowEdit> },
    );
    void ctx.state.edit({ op: 'setRows', changes });
  });
  return box;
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
  const mine =
    entry === null || (rowPictures.playerId !== null && entry.row.userId === rowPictures.playerId);
  if (mine) {
    const own = view.clip.player?.avatar;
    if (own !== undefined) return own.asset === null ? null : assetPictureUrl(own.asset.sha256);
    return rowPictures.avatarUrl(rowPictures.playerId);
  }
  return rowPictures.avatarUrl(entry.row.userId);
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
  pick: (id: RowId, event: MouseEvent) => void,
): HTMLElement {
  const { entry: first, view } = row.per[0]!;
  const shown = row.per.map(({ entry }) => entry.shown);
  const mixed = shown.some((value) => value !== shown[0]);
  const off = !mixed && !shown[0];
  // The tick was changed from what the score is without any change: a bullet before the place.
  const ticked = row.per.some(({ entry }) => entry.shown !== entry.automatic);
  const name = el('span', { class: 'studio-rows__name', text: first.row.username }, [
    first.origin === 'replay' ? el('i', { text: '= replay' }) : null,
  ]);
  const line = el(
    'div',
    {
      class: `studio-rows__row${off ? ' is-off' : ''}${selected ? ' is-selected' : ''}${
        row.per.some(({ entry }) => entry.edited) ? ' is-edited' : ''
      }${ticked ? ' is-ticked' : ''}`,
      attrs: { 'data-row': row.id },
    },
    [
      tick(ctx, row),
      el('span', { class: 'studio-rows__place', text: place }),
      picture(pictureOf(ctx, view, first)),
      name,
      el('span', {
        class: 'studio-rows__origin',
        text: originText(first),
      }),
      el('span', { class: 'studio-rows__value', text: valueText(first, order) }),
    ],
  );
  line.dataset.tip = rowTip(first);
  line.addEventListener('click', (event) => pick(row.id, event));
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
  const line = el('div', { class: 'studio-rows__row is-live', attrs: { 'data-row': 'live' } }, [
    box,
    el('span', { class: 'studio-rows__place', text: placeText(live?.rank, views.length > 1) }),
    picture(pictureOf(ctx, first, null)),
    el('span', {
      class: 'studio-rows__name',
      text: name === undefined || name === '' ? 'This replay' : name,
    }),
    el('span', { class: 'studio-rows__origin', text: 'replay' }),
    el('span', { class: 'studio-rows__value', text: figure(live?.value ?? null, order) }),
  ]);
  line.dataset.tip =
    'This replay. Always listed, in the place its value gives. Its name and picture are this clip’s Player values.';
  return line;
}

/** The heading: its name, the "add a row" button and the one that puts every row back. */
function heading(ctx: PanelContext, views: readonly BoardView[], tip: string): HTMLElement {
  const ids = views.map((view) => view.clip.id);
  const add = el('button', {
    class: 'icon-btn icon-btn--sm',
    attrs: {
      type: 'button',
      'aria-label': 'Add a row',
      'data-tip': 'Add a row of your own',
      'data-studio': 'rows-add',
    },
  });
  add.append(icon('plus', 'sm'));
  add.addEventListener('click', () => {
    const id = newRowName();
    const result = ctx.state.edit({
      op: 'addRows',
      clips: [...ids],
      row: { id, ...NEW_ROW },
    } satisfies TimelineEdit);
    if (result.ok) ctx.rowSelection.set(ids, [`a:${id}`]);
  });
  const changed = views.some((view) => view.clip.rows !== undefined);
  const reset = el('button', {
    class: 'icon-btn icon-btn--sm',
    attrs: {
      type: 'button',
      'aria-label': 'Reset the rows',
      'data-tip': changed
        ? 'Back to the scores as they come: every tick, typed value and added row'
        : 'Every row is as it comes',
      'data-studio': 'rows-reset',
    },
  });
  reset.append(icon('rotate-ccw', 'sm'));
  reset.disabled = !changed;
  reset.addEventListener('click', () => {
    ctx.rowSelection.set(ids, []);
    void ctx.state.edit({ op: 'resetRows', clips: [...ids] });
  });
  return withTip(
    el('div', { class: 'studio-sec studio-sec--tools', attrs: { 'data-prop': 'rows:add' } }, [
      el('span', { text: 'Rows' }),
      el('span', { class: 'studio-sec__tools' }, [add, reset]),
    ]),
    tip,
  );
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

/** The lines of the Rows section for `clips` (what `clipRowRows` holds); none for no leaderboard. */
export function drawRows(ctx: PanelContext, clips: readonly ElementClip[]): HTMLElement[] {
  const views = viewsOf(ctx, clips);
  if (views.length === 0) return [];
  const clipIds = views.map((view) => view.clip.id);
  const rows = unionRows(views);
  const order = views[0]!.query.order;
  const selected = ctx.rowSelection.rowsFor(clipIds).filter((id) => rows.some((r) => r.id === id));
  const pick = (id: RowId, event: MouseEvent): void => {
    ctx.rowSelection.set(
      clipIds,
      nextSelection(
        rows.map((row) => row.id),
        selected,
        id,
        event,
      ),
    );
  };
  // The places are the ones the style draws (one rule); a clip drawn nowhere now has none.
  const several = views.length > 1;
  const drawn = ctx.drawnRows(views[0]!.clip);
  const ranks = new Map<RowId, number | null>();
  for (const row of drawn ?? []) if (row.id !== undefined) ranks.set(row.id, row.rank);
  // The replay's row has one place and value on each leaderboard: with several selected it is
  // listed last with neither (the places of the scores are blank then too).
  const live = several ? null : liveOf(drawn);
  const list = ctx.rowsList.get(listDeps(views, ctx, selected, live?.rank ?? null), () => {
    const lines = rows.map((row) =>
      listRow(
        ctx,
        row,
        placeText(ranks.get(row.id), several),
        selected.includes(row.id),
        order,
        pick,
      ),
    );
    const own = liveLine(ctx, views, live, order);
    return el(
      'div',
      { class: 'studio-rows', attrs: { 'data-prop': 'rows:shown', 'data-studio': 'rows-list' } },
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
    el('span', { text: views.every((view) => view.query.order === order) ? order : 'Mixed' }),
  ]);
  const section: HTMLElement[] = [
    heading(ctx, views, views.length > 1 ? TIPS.several : TIPS.section),
    list,
    foot,
  ];
  if (selected.length > 0) {
    section.push(
      ...rowFields(
        ctx,
        views,
        rows.filter((row) => selected.includes(row.id)),
        rows,
      ),
    );
  }
  return section;
}
