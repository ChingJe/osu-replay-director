/**
 * The parts every list of scores in the inspector is made of: the leaderboard's Rows and a results
 * card's Top plays. Each score has a tick to leave it off or list it again, a click selects it
 * (Ctrl and Shift for more) and the fields of the selected scores are under the list, each with
 * the source's value until one is typed; the heading adds a score of the user's own and puts every
 * change back. The lists differ in what a score is (`ScoreListKind`): the rules of editing are
 * these, so the two behave as one.
 */

import type { RowId } from '@ord/core';
import type { TimelineEdit } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { icon } from '../../ui/icons.ts';
import type { PanelContext } from './context.ts';
import { keepsWhenEmptied } from './row-field-rules.ts';
import { withTip } from './parts.ts';

/** One score of a list as the inspector sees it. */
export interface ListEntry<R> {
  readonly id: RowId;
  /** The score as the card or board shows it when it is listed: what was typed is on it. */
  readonly row: R;
  /** The score as its source gives it, before what was typed; null for one of the user's own. */
  readonly source: R | null;
  /** Where it comes from (`website`, `added`, …). */
  readonly origin: string;
  /** Whether it is listed. */
  readonly shown: boolean;
  /** Whether it is listed when nothing was typed. */
  readonly automatic: boolean;
  /** Whether a value of it was typed (the tick alone is not one). */
  readonly edited: boolean;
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

/** A value of a score the user can type: text, or a picture the kind draws a control for. */
export interface ListField<R> {
  /** Its name in a score's stored values (`name`, `pp`…). */
  readonly key: string;
  readonly label: string;
  /** How a field typed as text is read and written; a picture field has no text. */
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
  /** What was typed for `key` of a score of `view` (undefined: it follows its source); an added score's value is its own. */
  typed(view: V, entry: ListEntry<R>, key: string): unknown;
  /** Whether the clip of `view` has anything of its own in this list. */
  changed(view: V): boolean;
  readonly edit: {
    set(
      changes: readonly {
        clip: string;
        row: RowId;
        set?: Record<string, unknown>;
        reset?: readonly string[];
      }[],
    ): TimelineEdit;
    /** A new score of the user's own for each clip, and its id. */
    add(clips: readonly string[]): { edit: TimelineEdit; id: RowId };
    remove(clips: readonly string[], rows: readonly RowId[]): TimelineEdit;
    reset(clips: readonly string[]): TimelineEdit;
  };
  /**
   * The control of a field that is no text (a picture), with the framing under it; the list
   * has none when all of its fields are text.
   */
  picture?(
    ctx: PanelContext,
    field: ListField<R>,
    targets: readonly Target<R, V>[],
    change: ListChange,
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
  add.addEventListener('click', () => {
    const { edit, id } = kind.edit.add(ids);
    if (ctx.state.edit(edit).ok) ctx.rowSelection.set(ctx.state.selected.clips, [id]);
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
      { class: 'studio-sec studio-sec--tools', attrs: { 'data-prop': `${kind.name}:add` } },
      [el('span', { text: kind.title }), el('span', { class: 'studio-sec__tools' }, [add, reset])],
    ),
    tip,
  );
}

/** Whether every value of `values` is the first one. */
function allSame(values: readonly unknown[]): boolean {
  return values.every((value) => JSON.stringify(value) === JSON.stringify(values[0]));
}

/** The text a score's value is typed as, '' for none. */
function textOf(format: (value: string | number) => string, value: string | number | null): string {
  return value === null ? '' : format(value);
}

/** The text field of one of a score's fields: empty follows the source. */
function textControl<R, V extends ListView<R>>(
  kind: ScoreListKind<R, V>,
  field: ListField<R>,
  targets: readonly Target<R, V>[],
  write: (value: string | number) => void,
  reset: () => void,
): HTMLElement {
  const text = field.text!;
  const shown = targets.map((target) => textOf(text.format, text.of(target.entry.row)));
  const mixed = !allSame(shown);
  const typed = targets.map((target) => {
    const value = kind.typed(target.view, target.entry, field.key);
    return value === undefined || value === null
      ? undefined
      : textOf(text.format, value as string | number);
  });
  let kept = !mixed && typed[0] !== undefined && allSame(typed) ? typed[0] : '';
  // A score of the user's own has no source: its value is always the one in the field.
  const placeholder = mixed
    ? 'Mixed'
    : targets[0]!.entry.source === null
      ? shown[0]!
      : textOf(text.format, text.of(targets[0]!.entry.source));
  const input = el('input', {
    class: mixed ? 'is-mixed' : '',
    attrs: {
      type: 'text',
      value: kept,
      placeholder: placeholder === '' ? '—' : placeholder,
      maxlength: String(text.maxLength),
      'aria-label': field.label,
      'data-field': `${kind.field}-${field.key}`,
    },
  });
  const done = (): void => {
    if (!input.isConnected || 'replaced' in input.dataset) return;
    const raw = input.value.trim();
    if (raw === kept) {
      input.value = kept;
      return;
    }
    if (raw === '') {
      // A score of the user's own has no source to go back to: an emptied field gets its value back.
      if (keepsWhenEmptied(targets.map((target) => target.entry))) {
        input.value = kept;
        return;
      }
      kept = '';
      reset();
      return;
    }
    const value = text.parse(raw);
    if (value === undefined) {
      input.value = kept;
      input.setAttribute('aria-invalid', 'true');
      return;
    }
    input.removeAttribute('aria-invalid');
    kept = raw;
    write(value);
  };
  input.addEventListener('change', done);
  input.addEventListener('blur', done);
  input.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key !== 'Enter') return;
    done();
    input.blur();
  });
  return el('label', { class: `input input--sm${text.number ? ' studio-num' : ''}` }, [input]);
}

/** One field's row: its label, its control and the reset that gives the source's value back. */
function fieldRow<R, V extends ListView<R>>(
  ctx: PanelContext,
  kind: ScoreListKind<R, V>,
  field: ListField<R>,
  targets: readonly Target<R, V>[],
  change: ListChange,
): HTMLElement {
  const typed = targets.map((target) => kind.typed(target.view, target.entry, field.key));
  // Scores of the user's own have no source: nothing to go back to.
  const anyTyped = typed.some(
    (value, at) => value !== undefined && targets[at]!.entry.origin !== 'added',
  );
  const reset = (): void => change(null, [field.key]);
  let control: HTMLElement;
  let below: HTMLElement | null = null;
  if (field.text === undefined) {
    const built = kind.picture!(ctx, field, targets, change);
    control = built.control;
    below = built.below;
  } else {
    const { text } = field;
    control = textControl(
      kind,
      field,
      targets,
      (value) => {
        // A value that is the source's own is no edit.
        const same = targets.map((target) => {
          const { source } = target.entry;
          return source !== null && text.of(source) === value;
        });
        if (same.every(Boolean)) change(null, [field.key]);
        else change({ [field.key]: value }, []);
      },
      reset,
    );
  }
  const label = el('span', { class: 'studio-row__label', text: field.label });
  const resetButton = el('button', {
    class: 'icon-btn icon-btn--sm player-reset',
    attrs: {
      type: 'button',
      'aria-label': `Reset ${field.label}`,
      'data-tip': 'Back to what the score says',
      'data-studio': `${kind.studio}-reset-${field.key}`,
    },
  });
  resetButton.append(icon('rotate-ccw', 'sm'));
  resetButton.style.visibility = anyTyped ? 'visible' : 'hidden';
  resetButton.addEventListener('click', reset);
  const main = el('div', { class: 'studio-row studio-row--player' }, [label, control, resetButton]);
  return el(
    'div',
    {
      class: `studio-player-field${anyTyped ? ' studio-player-field--edited' : ''}`,
      attrs: { 'data-prop': `${kind.name}:${field.key}` },
    },
    [main, below],
  );
}

/**
 * The fields of the scores `selected` (of the list `all`) of the clips `views`: the name of the
 * selection with its buttons, then a row for each field the scores have.
 */
export function scoreFields<R, V extends ListView<R>>(
  ctx: PanelContext,
  kind: ScoreListKind<R, V>,
  views: readonly V[],
  selected: readonly UnionRow<R, V>[],
  all: readonly UnionRow<R, V>[],
): HTMLElement[] {
  const targets: Target<R, V>[] = selected.flatMap((row) =>
    row.per.map(({ view, entry }) => ({ id: row.id, view, entry })),
  );
  if (targets.length === 0) return [];
  const clipIds = [...new Set(targets.map((target) => target.view.clip.id))];
  const change: ListChange = (set, reset) => {
    void ctx.state.edit(
      kind.edit.set(
        targets.map((target) => ({
          clip: target.view.clip.id,
          row: target.id,
          ...(set === null ? {} : { set }),
          ...(reset.length === 0 ? {} : { reset }),
        })),
      ),
    );
  };
  const first = targets[0]!.entry.row;
  const name = selected.length > 1 ? `${selected.length} ${kind.noun.many}` : kind.nameOf(first);
  const addedOnly = targets.every((target) => target.entry.origin === 'added');
  const anyEdited = targets.some((target) => target.entry.edited);
  const tools: HTMLElement[] = [];
  if (kind.sameName !== undefined) {
    const { sameName } = kind;
    const select = el('button', {
      class: 'icon-btn icon-btn--sm',
      attrs: {
        type: 'button',
        'aria-label': sameName.tip,
        'data-tip': sameName.tip,
        'data-studio': `${kind.studio}-same-name`,
      },
    });
    select.append(icon('mouse-pointer', 'sm'));
    select.addEventListener('click', () => {
      const wanted = sameName.nameOf(selected[0]!);
      const ids = all.filter((row) => sameName.nameOf(row) === wanted).map((row) => row.id);
      ctx.rowSelection.set(ctx.state.selected.clips, ids);
      ctx.state.say(
        ids.length === 1
          ? `Selected the ${kind.noun.one} named ${wanted}.`
          : `Selected the ${ids.length} ${kind.noun.many} named ${wanted}.`,
      );
    });
    tools.push(select);
  }
  if (addedOnly) {
    const remove = el('button', {
      class: 'icon-btn icon-btn--sm',
      attrs: {
        type: 'button',
        'aria-label': `Delete the added ${kind.noun.many}`,
        'data-tip': `Delete the added ${kind.noun.many}`,
        'data-studio': `${kind.studio}-delete`,
      },
    });
    remove.append(icon('trash-2', 'sm'));
    remove.addEventListener('click', () => {
      ctx.rowSelection.set(ctx.state.selected.clips, []);
      void ctx.state.edit(
        kind.edit.remove(
          clipIds,
          selected.map((row) => row.id),
        ),
      );
    });
    tools.push(remove);
  }
  const resetRow = el('button', {
    class: 'icon-btn icon-btn--sm',
    attrs: {
      type: 'button',
      'aria-label': `Reset the ${kind.noun.many}`,
      'data-tip': 'Back to what the score says',
      'data-studio': `${kind.studio}-reset-row`,
    },
  });
  resetRow.append(icon('rotate-ccw', 'sm'));
  resetRow.disabled = !anyEdited;
  resetRow.addEventListener('click', () =>
    change(
      null,
      kind.fields.map((field) => field.key),
    ),
  );
  tools.push(resetRow);
  const heading = withTip(
    el('div', { class: 'studio-sec studio-sec--tools studio-sec--sub' }, [
      el('span', { text: name }),
      el('span', { class: 'studio-sec__tools' }, tools),
    ]),
    clipIds.length > 1 ? kind.tips.fieldsSeveral(targets.length, clipIds.length) : kind.tips.fields,
  );
  return [heading, ...kind.fields.map((field) => fieldRow(ctx, kind, field, targets, change))];
}
