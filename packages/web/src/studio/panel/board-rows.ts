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
import { icon } from '../../ui/icons.ts';
import type { PanelContext } from './context.ts';
import { nextSelection } from './row-selection.ts';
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
        : 'A score of the website. A score of the player follows the Player values of this clip unless typed here.';
  return entry.edited ? `${note} Edited.` : note;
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

/** One line of the list. */
function listRow(
  ctx: PanelContext,
  row: UnionRow,
  selected: boolean,
  order: BoardQuery['order'],
  pick: (id: RowId, event: MouseEvent) => void,
): HTMLElement {
  const first = row.per[0]!.entry;
  const shown = row.per.map(({ entry }) => entry.shown);
  const mixed = shown.some((value) => value !== shown[0]);
  const off = !mixed && !shown[0];
  const name = el('span', { class: 'studio-rows__name', text: first.row.username }, [
    first.origin === 'replay' ? el('i', { text: '= replay' }) : null,
  ]);
  const line = el(
    'div',
    {
      class: `studio-rows__row${off ? ' is-off' : ''}${selected ? ' is-selected' : ''}${
        row.per.some(({ entry }) => entry.edited) ? ' is-edited' : ''
      }`,
      attrs: { 'data-row': row.id },
    },
    [
      tick(ctx, row),
      name,
      el('span', {
        class: 'studio-rows__origin',
        text: first.origin === 'replay' ? 'replay' : first.origin === 'added' ? 'added' : 'website',
      }),
      el('span', { class: 'studio-rows__value', text: valueText(first, order) }),
    ],
  );
  line.dataset.tip = rowTip(first);
  line.addEventListener('click', (event) => pick(row.id, event));
  return line;
}

/**
 * The replay's own row: always listed (it is the play), in the place its value gives as the play
 * goes on, so it has no place here; its name and picture are the clip's Player values.
 */
function liveLine(views: readonly BoardView[]): HTMLElement {
  const name = views.length === 1 ? views[0]!.clip.player?.name : undefined;
  const box = el('input', {
    attrs: { type: 'checkbox', 'aria-label': 'List this replay', 'data-field': 'row-shown-live' },
  });
  box.checked = true;
  box.disabled = true;
  const line = el('div', { class: 'studio-rows__row is-live', attrs: { 'data-row': 'live' } }, [
    box,
    el('span', { class: 'studio-rows__name', text: name ?? 'This replay' }),
    el('span', { class: 'studio-rows__origin', text: 'replay' }),
    el('span', { class: 'studio-rows__value', text: '' }),
  ]);
  line.dataset.tip =
    'This replay. Always listed, in the place its value gives as the play goes on. Its name and picture are this clip’s Player values.';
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
        ? 'Back to the website’s scores: every tick, typed value and added row'
        : 'Every row is the website’s',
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

/**
 * The list built last, with what it was built from. The inspector is drawn again for every
 * frame the playhead moves to, and a list of a hundred rows is not made again for that: while the
 * clips (a change of the project makes other objects), the scores known and the rows selected are
 * the same it is the same element, which keeps its scroll position in the inspector.
 */
let lastList: { readonly deps: readonly unknown[]; readonly list: HTMLElement } | null = null;

function cachedList(deps: readonly unknown[], make: () => HTMLElement): HTMLElement {
  if (
    lastList !== null &&
    lastList.deps.length === deps.length &&
    lastList.deps.every((dep, at) => dep === deps[at])
  ) {
    return lastList.list;
  }
  const list = make();
  lastList = { deps, list };
  return list;
}

/** The Rows section of the leaderboards among `clips`: nothing when there is none. */
export function clipRowRows(ctx: PanelContext, clips: readonly ElementClip[]): HTMLElement[] {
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
  const list = cachedList([...clips, ctx.boardsVersion, selected.join(',')], () =>
    el(
      'div',
      { class: 'studio-rows', attrs: { 'data-prop': 'rows:shown', 'data-studio': 'rows-list' } },
      [
        liveLine(views),
        ...(rows.length === 0
          ? [el('div', { class: 'studio-rows__none', text: 'No scores' })]
          : rows.map((row) => listRow(ctx, row, selected.includes(row.id), order, pick))),
      ],
    ),
  );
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
