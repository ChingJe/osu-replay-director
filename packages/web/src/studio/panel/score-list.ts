/**
 * The parts every list of scores in the inspector is made of: the leaderboard's Rows and a results
 * card's Top plays. Each score has a tick to leave it off or list it again, a click selects it
 * (Ctrl and Shift for more) and the fields of the selected scores are under the list
 * (`score-fields.ts`), each with the value the score started with until one is typed; the heading
 * adds a score of the user's own and puts every change back. The lists differ in what a score is
 * (`ScoreListKind`): the rules of editing are these, so the two behave as one.
 */

import type { RowId } from '@ord/core';
import type { TimelineEdit } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { icon } from '../../ui/icons.ts';
import { rowKey } from '../../ui/list-keys.ts';
import { showToast } from '../../ui/toast.ts';
import type { PanelContext } from './context.ts';
import { withTip } from './parts.ts';
import { nextSelection } from './row-selection.ts';

/** One score of a list as the inspector sees it. */
export interface ListEntry<R> {
  readonly id: RowId;
  /** The score as the card or board shows it when it is listed: what was typed is on it. */
  readonly row: R;
  /**
   * The score with the values it started with, before what was typed: its source's, or for one
   * of the user's own those it was added with.
   */
  readonly source: R;
  /** Where it comes from (`website`, `added`, …). */
  readonly origin: string;
  /** Whether it is listed. */
  readonly shown: boolean;
  /** Whether it is listed when nothing was typed. */
  readonly automatic: boolean;
  /** Whether a value of it was typed (the tick alone is not one). */
  readonly edited: boolean;
  /**
   * Whether its grade is the usual band of the accuracy it shows: a score stored without a
   * grade that has none typed. Its accuracy then changes the grade that is drawn.
   */
  readonly gradeFollowsAccuracy: boolean;
}

/** One clip of the selection and the scores its list has. */
export interface ListView<R> {
  readonly clip: { readonly id: string };
  readonly entries: readonly ListEntry<R>[];
}

/** One score of the list: its entry in each clip of the selection that lists it. */
export interface UnionRow<R, V extends ListView<R>> {
  readonly id: RowId;
  readonly per: readonly { readonly view: V; readonly entry: V['entries'][number] }[];
}

/**
 * A value of a score the user can type: as text (`text`), as one of a few choices (`choice`), or,
 * with neither, a picture the kind draws a control for.
 */
export interface ListField<R> {
  /** Its name in a score's stored values (`name`, `pp`…). */
  readonly key: string;
  readonly label: string;
  /** How a field typed as text is read and written. */
  readonly text?: {
    readonly maxLength: number;
    /** The text of a stored value. */
    format(value: string | number): string;
    /** The value typed as text; undefined: it is not a value of the field. */
    parse(raw: string): string | number | undefined;
    /** The score's value as the field shows it. */
    of(row: R): string | number | null;
    /** Typed in a field narrower than a name: numbers are set in tabular figures. */
    readonly number: boolean;
    /** What the field says while the score has no value to show (how one is typed); a dash when absent. */
    readonly none?: string;
  };
  /** How a field chosen from a menu is read: its choices, and the score's value among them. */
  readonly choice?: {
    readonly options: readonly string[];
    of(row: R): string;
    /**
     * Whether the score's value is worked out from another of its values while none is typed (a
     * grade that follows the accuracy): putting the field back then shows that, not the value
     * the score started with.
     */
    derived(entry: ListEntry<R>): boolean;
  };
}

/** The one place a list's edits and wording differ from another's. */
export interface ScoreListKind<R, V extends ListView<R>> {
  /** The list's name in `data-prop` (`rows`, `topPlays`): `<name>:shown`, `<name>:add`, `<name>:<field>`. */
  readonly name: string;
  /** The prefix of the `data-field` of a tick or a field (`row`, `top`). */
  readonly field: string;
  /** The prefix of the `data-studio` of the list and its buttons (`rows`, `top-plays`). */
  readonly studio: string;
  readonly title: string;
  /** What one score and several are called in a label. */
  readonly noun: { readonly one: string; readonly many: string };
  readonly fields: readonly ListField<R>[];
  /** What the list says of itself on hover: for one clip, and for several; and its fields' heading. */
  readonly tips: {
    readonly section: string;
    readonly several: string;
    readonly fields: string;
    fieldsSeveral(scores: number, clips: number): string;
  };
  /** What the heading's reset button says when something is changed, and when nothing is. */
  readonly resetTips: { readonly changed: string; readonly clean: string };
  /** The name of a score, for the tick's label and the heading of the fields. */
  nameOf(row: R): string;
  /** What was typed for `key` of a score of `view`; undefined: it shows the value it started with. */
  typed(view: V, entry: ListEntry<R>, key: string): unknown;
  /**
   * The values of a score the clip of `view` can type: the ones its style draws and the one the
   * list is ranked by. The others are greyed: typing them would change nothing.
   */
  typable(view: V): ReadonlySet<string>;
  /** Whether the clip of `view` has anything of its own in this list. */
  changed(view: V): boolean;
  /**
   * The place the play has in the list of the clip `id` as the project has it now, where the
   * play ends (1 for the first); null when it is not known or the play is not in the list.
   */
  playPlace(ctx: PanelContext, id: string): number | null;
  /**
   * What the plus button says of the play once a score is added: `place` names its place
   * ("… stays #3."), `unknown` is the sentence for a play without one.
   */
  readonly added: { readonly place: string; readonly unknown: string };
  readonly edit: {
    set(
      changes: readonly {
        clip: string;
        row: RowId;
        set?: Record<string, unknown>;
        reset?: readonly string[];
      }[],
    ): TimelineEdit;
    /**
     * How a score of the user's own is added to the clips of `views`: the edit that adds the
     * score named `id` with the values the play ends on. Null while those are not known.
     */
    add(ctx: PanelContext, views: readonly V[]): ((id: string) => TimelineEdit) | null;
    remove(clips: readonly string[], rows: readonly RowId[]): TimelineEdit;
    reset(clips: readonly string[]): TimelineEdit;
  };
  /**
   * The control of a field that is a picture, with the framing under it (none while the field
   * is greyed, `off`).
   */
  picture(
    ctx: PanelContext,
    field: ListField<R>,
    targets: readonly Target<R, V>[],
    change: ListChange,
    each: ListChangeEach,
    off: boolean,
  ): { control: HTMLElement; below: HTMLElement | null };
  /** The button that selects the scores of one name, when the list has it. */
  readonly sameName?: {
    /** The name of the score a selection stands for. */
    nameOf(row: UnionRow<R, V>): string;
    readonly tip: string;
  };
}

/** One selected score in one clip. */
export interface Target<R, V extends ListView<R>> {
  readonly id: RowId;
  readonly view: V;
  readonly entry: V['entries'][number];
}

/** Writes a change to every selected score: what to set, and which fields to put back. */
export type ListChange = (set: Record<string, unknown> | null, reset: readonly string[]) => void;

/** Writes a value of its own to each score named (by its place among the selected scores): what to set. */
export type ListChangeEach = (
  sets: readonly { readonly target: number; readonly set: Record<string, unknown> }[],
) => void;

/** The scores of the clips `views`, each once, in the order they are first listed. */
export function unionRows<R, V extends ListView<R>>(views: readonly V[]): UnionRow<R, V>[] {
  const found = new Map<RowId, { view: V; entry: V['entries'][number] }[]>();
  for (const view of views) {
    for (const entry of view.entries) {
      const list = found.get(entry.id) ?? [];
      list.push({ view, entry: entry as V['entries'][number] });
      found.set(entry.id, list);
    }
  }
  return [...found].map(([id, per]) => ({ id, per }));
}

/** A score's tick: it is listed, left off, or listed in some of the clips. */
export function tickBox<R, V extends ListView<R>>(
  ctx: PanelContext,
  kind: ScoreListKind<R, V>,
  row: UnionRow<R, V>,
): HTMLInputElement {
  const listed = row.per.map(({ entry }) => entry.shown);
  const box = el('input', {
    attrs: {
      type: 'checkbox',
      'aria-label': `List ${kind.nameOf(row.per[0]!.entry.row)}`,
      'data-field': `${kind.field}-shown-${row.id}`,
    },
  });
  box.checked = listed[0]!;
  box.indeterminate = listed.some((value) => value !== listed[0]);
  box.addEventListener('click', (event) => event.stopPropagation());
  box.addEventListener('change', () => {
    const changes = row.per.map(({ view, entry }) =>
      // Ticked as the score is without any change: nothing to keep.
      box.checked === entry.automatic
        ? { clip: view.clip.id, row: row.id, reset: ['shown'] }
        : { clip: view.clip.id, row: row.id, set: { shown: box.checked } },
    );
    void ctx.state.edit(kind.edit.set(changes));
  });
  return box;
}

/** What a line of the list holds, its tick first, as the cells of a row of a grid. */
export function rowCells(tick: HTMLInputElement, ...cells: HTMLElement[]): HTMLElement[] {
  const all = [el('span', { class: 'studio-rows__tick' }, [tick]), ...cells];
  for (const cell of all) cell.setAttribute('role', 'gridcell');
  return all;
}

export function selectableLines(
  ctx: PanelContext,
  ids: readonly RowId[],
  selected: readonly RowId[],
  draw: (id: RowId, at: number) => HTMLElement,
): HTMLElement[] {
  const lines = ids.map(draw);
  /** Tab stops at one score of the list and at its tick, not at each of a hundred. */
  const stopAt = (stop: HTMLElement | undefined): void => {
    for (const line of lines) {
      const tabindex = line === stop ? '0' : '-1';
      line.setAttribute('tabindex', tabindex);
      line.querySelector('input')?.setAttribute('tabindex', tabindex);
    }
  };
  const last = selected.at(-1);
  stopAt(lines[last === undefined ? 0 : ids.indexOf(last)]);
  lines.forEach((line, at) => {
    const pick = (event: MouseEvent | KeyboardEvent): void =>
      ctx.rowSelection.set(
        ctx.state.selected.clips,
        nextSelection(ids, selected, ids[at]!, event),
        ids[at]!,
      );
    line.setAttribute('role', 'row');
    line.setAttribute('aria-selected', String(selected.includes(ids[at]!)));
    line.addEventListener('click', pick);
    line.addEventListener('focusin', () => stopAt(line));
    line.addEventListener('keydown', (event) =>
      rowKey(event, line, { rows: () => lines, choose: pick }),
    );
    // A score clicked does not take the focus: the arrows and Space stay the timeline's.
    line.addEventListener('mousedown', (event) => {
      if ((event.target as Element).closest('input') !== null) return;
      event.preventDefault();
      (document.activeElement as HTMLElement | null)?.blur();
    });
  });
  return lines;
}

/** What the "add a score" button says while the values a new score starts with are not known. */
const NOT_LOADED_TIP = 'The play is still loading: its values are not known yet.';

/** A name for a score the user adds: unique among the scores of a clip. */
function newScoreName(): string {
  return `n${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * What is said once a score was added: where the play stands with it (`after`), and whether that
 * is where it stood (`before`). A score is added with the play's values, right below the play,
 * so the place stays; the other wordings are for a list that says otherwise.
 */
function addedNotice(
  words: { readonly place: string; readonly unknown: string },
  before: number | null,
  after: number | null,
): string {
  if (after === null) return `Added. ${words.unknown}`;
  if (before === after) return `Added. ${words.place} stays #${after}.`;
  if (before === null) return `Added. ${words.place} is #${after}.`;
  return `Added. ${words.place} went from #${before} to #${after}.`;
}

/** The heading: its name, the "add a score" button and the one that puts every score back. */
export function listHeading<R, V extends ListView<R>>(
  ctx: PanelContext,
  kind: ScoreListKind<R, V>,
  views: readonly V[],
  tip: string,
): HTMLElement {
  const ids = views.map((view) => view.clip.id);
  const add = el('button', {
    class: 'icon-btn icon-btn--sm',
    attrs: {
      type: 'button',
      'aria-label': `Add a ${kind.noun.one}`,
      'data-tip': `Add a ${kind.noun.one} of your own`,
      'data-studio': `${kind.studio}-add`,
    },
  });
  add.append(icon('plus', 'sm'));
  const adding = kind.edit.add(ctx, views);
  if (adding === null) {
    add.disabled = true;
    add.dataset.tip = NOT_LOADED_TIP;
  }
  add.addEventListener('click', () => {
    if (adding === null) return;
    // One name for every clip selected: the new score is one score of the list.
    const name = newScoreName();
    // The place of the play is the first clip's, as the places of the list are.
    const first = ids[0]!;
    const before = kind.playPlace(ctx, first);
    if (!ctx.state.edit(adding(name)).ok) return;
    ctx.rowSelection.set(ctx.state.selected.clips, [`a:${name}`]);
    showToast(addedNotice(kind.added, before, kind.playPlace(ctx, first)));
  });
  const changed = views.some((view) => kind.changed(view));
  const reset = el('button', {
    class: 'icon-btn icon-btn--sm',
    attrs: {
      type: 'button',
      'aria-label': `Reset the ${kind.noun.many}`,
      'data-tip': changed ? kind.resetTips.changed : kind.resetTips.clean,
      'data-studio': `${kind.studio}-reset`,
    },
  });
  reset.append(icon('rotate-ccw', 'sm'));
  reset.disabled = !changed;
  reset.addEventListener('click', () => {
    ctx.rowSelection.set(ctx.state.selected.clips, []);
    void ctx.state.edit(kind.edit.reset(ids));
  });
  return withTip(
    el(
      'div',
      {
        class: 'studio-sec studio-sec--tools',
        attrs: { 'data-prop': `${kind.name}:add`, 'data-focus-key': `${kind.name}:add` },
      },
      [el('span', { text: kind.title }), el('span', { class: 'studio-sec__tools' }, [add, reset])],
    ),
    tip,
  );
}
