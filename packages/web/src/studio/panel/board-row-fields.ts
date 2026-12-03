/**
 * The fields of the rows selected in the inspector's Rows list: what each row shows (its name,
 * picture, score, accuracy, combo, mods and pp), each with what its source gives until a value is
 * typed. A value is written to every selected row of every selected leaderboard that lists it, in
 * one step of the history; a value typed that is the source's own is no edit.
 */

import { BOARD_ROWS_LIMITS } from '@ord/core';
import type { BoardRowEntry, FramedPicture, LeaderboardRow, RowEdit, RowId } from '@ord/core';
import { el } from '../../dom.ts';
import { icon } from '../../ui/icons.ts';
import { pictureControl } from '../../ui/player-controls.ts';
import { NUMBER_KINDS, wholeNumber } from '../../ui/player-numbers.ts';
import type { NumberKind } from '../../ui/player-numbers.ts';
import type { BoardView, UnionRow } from './board-rows.ts';
import type { PanelContext } from './context.ts';
import { withTip } from './parts.ts';

/** A field of a row that holds a value to type. */
type FieldKey = 'name' | 'avatar' | 'score' | 'accuracy' | 'combo' | 'mods' | 'pp';

/** One selected row in one leaderboard. */
interface Target {
  readonly id: RowId;
  readonly view: BoardView;
  readonly entry: BoardRowEntry;
}

/** How a field is typed: as text, parsed to the value stored. */
interface TextKind {
  readonly maxLength: number;
  /** The text of a stored value. */
  format(value: string | number): string;
  /** The value typed as text; undefined: it is not a value of the field. */
  parse(raw: string): string | number | undefined;
  /** The value of the row `row` as the field shows it. */
  of(row: LeaderboardRow): string | number | null;
}

const LABELS: Readonly<Record<FieldKey, string>> = {
  name: 'Name',
  avatar: 'Picture',
  score: 'Score',
  accuracy: 'Accuracy',
  combo: 'Combo',
  mods: 'Mods',
  pp: 'pp',
};

/** The fields in the order they are listed. */
const FIELDS: readonly FieldKey[] = ['name', 'avatar', 'score', 'accuracy', 'combo', 'mods', 'pp'];

const SCORE = wholeNumber(BOARD_ROWS_LIMITS.score, false);
const COMBO = wholeNumber(BOARD_ROWS_LIMITS.combo, false);
const NUMBERS: Readonly<Record<'score' | 'accuracy' | 'combo' | 'pp', NumberKind>> = {
  score: SCORE,
  accuracy: NUMBER_KINDS.accuracy!,
  combo: COMBO,
  pp: NUMBER_KINDS.pp!,
};

/** What mods are typed as: acronyms written together; `none` for no mods. */
const NO_MODS = /^(none|nm|-|—)$/i;
const MODS_TEXT = /^(?:[A-Za-z0-9]{2}){1,8}$/;

/** How each text field is typed. */
const KINDS: Readonly<Record<Exclude<FieldKey, 'avatar'>, TextKind>> = {
  name: {
    maxLength: BOARD_ROWS_LIMITS.name,
    format: String,
    parse: (raw) => raw,
    of: (row) => row.username,
  },
  score: numberKind('score', (row) => row.total),
  accuracy: numberKind('accuracy', (row) => row.accuracy),
  combo: numberKind('combo', (row) => row.maxCombo),
  mods: {
    maxLength: 16,
    format: (value) => (value === '' ? 'none' : String(value)),
    parse: (raw) => (NO_MODS.test(raw) ? '' : MODS_TEXT.test(raw) ? raw.toUpperCase() : undefined),
    of: (row) => row.mods.filter((mod) => mod !== 'CL').join(''),
  },
  pp: numberKind('pp', (row) => row.pp),
};

function numberKind(
  key: keyof typeof NUMBERS,
  of: (row: LeaderboardRow) => number | null,
): TextKind {
  const kind = NUMBERS[key];
  return {
    maxLength: 16,
    format: (value) => kind.format(Number(value)),
    parse: (raw) => {
      const value = kind.parse(raw);
      return value === null ? undefined : value;
    },
    of,
  };
}

/** The text a row's value is typed as, '' for none. */
function textOf(kind: TextKind, value: string | number | null): string {
  return value === null ? '' : kind.format(value);
}

/** What the row has typed for `field` (undefined: it follows its source). */
function typedOf(target: Target, field: FieldKey): unknown {
  const { entry, view, id } = target;
  if (entry.origin === 'added') {
    const row = view.clip.rows?.added.find((added) => `a:${added.id}` === id);
    return (row as unknown as Record<string, unknown> | undefined)?.[field];
  }
  return (view.clip.rows?.edits[id] as Record<string, unknown> | undefined)?.[field];
}

/** Whether every value of `values` is the first one. */
function allSame(values: readonly unknown[]): boolean {
  return values.every((value) => JSON.stringify(value) === JSON.stringify(values[0]));
}

/** The text field of one of the row fields: empty follows the source. */
function textControl(
  field: Exclude<FieldKey, 'avatar'>,
  targets: readonly Target[],
  write: (value: string | number) => void,
  reset: () => void,
): HTMLElement {
  const kind = KINDS[field];
  const shown = targets.map((target) => textOf(kind, kind.of(target.entry.row)));
  const mixed = !allSame(shown);
  const typed = targets.map((target) => {
    const value = typedOf(target, field);
    return value === undefined || value === null
      ? undefined
      : textOf(kind, value as string | number);
  });
  let kept = !mixed && typed[0] !== undefined && allSame(typed) ? typed[0] : '';
  // A row of the user's own has no source: its value is always the one in the field.
  const placeholder = mixed
    ? 'Mixed'
    : targets[0]!.entry.source === null
      ? shown[0]!
      : textOf(kind, kind.of(targets[0]!.entry.source));
  const input = el('input', {
    class: mixed ? 'is-mixed' : '',
    attrs: {
      type: 'text',
      value: kept,
      placeholder: placeholder === '' ? '—' : placeholder,
      maxlength: String(kind.maxLength),
      'aria-label': LABELS[field],
      'data-field': `row-${field}`,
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
      // A row of the user's own has no score to go back to: an emptied field gets its value back.
      if (targets.every((target) => target.entry.source === null)) {
        input.value = kept;
        return;
      }
      kept = '';
      reset();
      return;
    }
    const value = kind.parse(raw);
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
  return el('label', { class: `input input--sm${field === 'name' ? '' : ' studio-num'}` }, [input]);
}

/** One field's row: its label, its control and the reset that gives the source's value back. */
function fieldRow(
  ctx: PanelContext,
  field: FieldKey,
  targets: readonly Target[],
  change: (set: Partial<RowEdit> | null, reset: readonly (keyof RowEdit)[]) => void,
): HTMLElement {
  const typed = targets.map((target) => typedOf(target, field));
  // Rows of the user's own have no source: nothing to go back to.
  const anyTyped = typed.some(
    (value, at) => value !== undefined && targets[at]!.entry.origin !== 'added',
  );
  const reset = (): void => change(null, [field]);
  let control: HTMLElement;
  let below: HTMLElement | null = null;
  if (field === 'avatar') {
    const mixed = !allSame(typed);
    const own = typed[0] as FramedPicture | undefined;
    const built = pictureControl({
      field: 'avatar',
      value: mixed ? 'mixed' : own,
      files: ctx.files,
      framing: targets.length === 1,
      dataLabel: targets.every((target) => target.entry.origin === 'added') ? 'None' : 'Website',
      toast: (message) => ctx.state.say(message),
      choose: (asset) => change({ avatar: { asset, frame: { x: 0, y: 0, scale: 1 } } }, []),
      none: () => change({ avatar: { asset: null, frame: { x: 0, y: 0, scale: 1 } } }, []),
      frame: (frame) => {
        if (own?.asset != null) change({ avatar: { asset: own.asset, frame } }, []);
      },
    });
    control = built.control;
    below = built.framing;
  } else {
    const kind = KINDS[field];
    control = textControl(
      field,
      targets,
      (value) => {
        // A value that is the source's own is no edit.
        const same = targets.map((target) => {
          const source = target.entry.source;
          return source !== null && kind.of(source) === value;
        });
        if (same.every(Boolean)) change(null, [field]);
        else change({ [field]: value } as Partial<RowEdit>, []);
      },
      reset,
    );
  }
  const label = el('span', { class: 'studio-row__label', text: LABELS[field] });
  const resetButton = el('button', {
    class: 'icon-btn icon-btn--sm player-reset',
    attrs: {
      type: 'button',
      'aria-label': `Reset ${LABELS[field]}`,
      'data-tip': 'Back to what the score says',
      'data-studio': `rows-reset-${field}`,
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
      attrs: { 'data-prop': `rows:${field}` },
    },
    [main, below],
  );
}

/**
 * The fields of the rows `selected` (of the list `all`) of the leaderboards `views`: the name of
 * the selection with its buttons, then a row for each field the rows have.
 */
export function rowFields(
  ctx: PanelContext,
  views: readonly BoardView[],
  selected: readonly UnionRow[],
  all: readonly UnionRow[],
): HTMLElement[] {
  const targets: Target[] = selected.flatMap((row) =>
    row.per.map(({ view, entry }) => ({ id: row.id, view, entry })),
  );
  if (targets.length === 0) return [];
  const clipIds = [...new Set(targets.map((target) => target.view.clip.id))];
  const allClipIds = views.map((view) => view.clip.id);
  const change = (set: Partial<RowEdit> | null, reset: readonly (keyof RowEdit)[]): void => {
    void ctx.state.edit({
      op: 'setRows',
      changes: targets.map((target) => ({
        clip: target.view.clip.id,
        row: target.id,
        ...(set === null ? {} : { set }),
        ...(reset.length === 0 ? {} : { reset: [...reset] }),
      })),
    });
  };
  const first = targets[0]!.entry.row;
  const name = selected.length > 1 ? `${selected.length} rows` : first.username;
  const addedOnly = targets.every((target) => target.entry.origin === 'added');
  const anyEdited = targets.some((target) => target.entry.edited);
  const tools: HTMLElement[] = [];
  const select = el('button', {
    class: 'icon-btn icon-btn--sm',
    attrs: {
      type: 'button',
      'aria-label': 'Select the rows with the same name',
      'data-tip': 'Select the rows with the same name',
      'data-studio': 'rows-same-name',
    },
  });
  select.append(icon('mouse-pointer', 'sm'));
  select.addEventListener('click', () => {
    const wanted = selected[0]!.per[0]!.entry.source?.username ?? first.username;
    const ids = all
      .filter((row) => {
        const entry = row.per[0]!.entry;
        return (entry.source?.username ?? entry.row.username) === wanted;
      })
      .map((row) => row.id);
    ctx.rowSelection.set(allClipIds, ids);
    ctx.state.say(
      ids.length === 1
        ? `Selected the row named ${wanted}.`
        : `Selected the ${ids.length} rows named ${wanted}.`,
    );
  });
  tools.push(select);
  if (addedOnly) {
    const remove = el('button', {
      class: 'icon-btn icon-btn--sm',
      attrs: {
        type: 'button',
        'aria-label': 'Delete the added rows',
        'data-tip': 'Delete the added rows',
        'data-studio': 'rows-delete',
      },
    });
    remove.append(icon('trash-2', 'sm'));
    remove.addEventListener('click', () => {
      ctx.rowSelection.set(allClipIds, []);
      void ctx.state.edit({
        op: 'removeRows',
        clips: clipIds,
        rows: selected.map((row) => row.id),
      });
    });
    tools.push(remove);
  }
  const resetRow = el('button', {
    class: 'icon-btn icon-btn--sm',
    attrs: {
      type: 'button',
      'aria-label': 'Reset the rows',
      'data-tip': 'Back to what the score says',
      'data-studio': 'rows-reset-row',
    },
  });
  resetRow.append(icon('rotate-ccw', 'sm'));
  resetRow.disabled = !anyEdited;
  resetRow.addEventListener('click', () =>
    change(null, ['name', 'avatar', 'score', 'accuracy', 'combo', 'mods', 'pp']),
  );
  tools.push(resetRow);
  const heading = withTip(
    el('div', { class: 'studio-sec studio-sec--tools studio-sec--sub' }, [
      el('span', { text: name }),
      el('span', { class: 'studio-sec__tools' }, tools),
    ]),
    clipIds.length > 1
      ? `One edit sets the value in each of the ${targets.length} selected rows (on ${clipIds.length} leaderboards).`
      : 'What this row shows. A typed value wins over the score’s own.',
  );
  return [heading, ...FIELDS.map((field) => fieldRow(ctx, field, targets, change))];
}
