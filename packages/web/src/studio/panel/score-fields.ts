/**
 * The fields of the scores selected in a list of scores (`score-list.ts`): the name of the
 * selection with its buttons, then one row for each value a score has, always all of them. A
 * field shows the value the score started with (the website's, the replay file's, or the one a
 * score of the user's own was added with) until one is typed over it, and its reset gives that
 * value back. A value the style of no selected clip draws is greyed: it cannot be typed and its
 * own reset is off, since typing it would change nothing; what was typed for it before stays on
 * the clip, is shown, and is cleared with the rest by the reset of the whole score.
 */

import { rowFieldEditableInAny } from '@ord/core';
import { el } from '../../dom.ts';
import { icon } from '../../ui/icons.ts';
import { Select } from '../../ui/select.ts';
import type { PanelContext } from './context.ts';
import { withTip } from './parts.ts';
import type {
  ListChange,
  ListField,
  ListView,
  ScoreListKind,
  Target,
  UnionRow,
} from './score-list.ts';

/** What a greyed field says on hover, and its controls with it. */
const OFF_TIP = 'This clip’s style does not draw it.';

/** Whether every value of `values` is the first one. */
function allSame(values: readonly unknown[]): boolean {
  return values.every((value) => JSON.stringify(value) === JSON.stringify(values[0]));
}

/** The text a score's value is typed as, '' for none. */
function textOf(format: (value: string | number) => string, value: string | number | null): string {
  return value === null ? '' : format(value);
}

/** The text field of one of a score's fields: empty shows the value the score started with. */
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
  const started = textOf(text.format, text.of(targets[0]!.entry.source));
  const placeholder = mixed ? 'Mixed' : started === '' ? (text.none ?? '—') : started;
  const input = el('input', {
    class: mixed ? 'is-mixed' : '',
    attrs: {
      type: 'text',
      value: kept,
      placeholder,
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

/**
 * The menu of a field chosen from a few values: it shows the value the scores show, in the
 * fainter ink of a value that was not typed while none was.
 */
function choiceControl<R, V extends ListView<R>>(
  kind: ScoreListKind<R, V>,
  field: ListField<R>,
  targets: readonly Target<R, V>[],
  anyTyped: boolean,
  write: (value: string) => void,
): HTMLElement {
  const choice = field.choice!;
  const shown = targets.map((target) => choice.of(target.entry.row));
  const mixed = !allSame(shown);
  const select = new Select<string>({
    label: field.label,
    name: `${kind.field}-${field.key}`,
    small: true,
    options: choice.options.map((value) => ({ value, label: value })),
    value: mixed ? null : shown[0]!,
    emptyLabel: 'Mixed',
    onChange: write,
  });
  if (!anyTyped) select.element.classList.add('studio-score-choice--started');
  return select.element;
}

/** One field's row: its label, its control and the reset that gives the starting value back. */
function fieldRow<R, V extends ListView<R>>(
  ctx: PanelContext,
  kind: ScoreListKind<R, V>,
  field: ListField<R>,
  targets: readonly Target<R, V>[],
  change: ListChange,
): HTMLElement {
  const typed = targets.map((target) => kind.typed(target.view, target.entry, field.key));
  const anyTyped = typed.some((value) => value !== undefined);
  // Typed where the style of any selected clip draws it; the value is written to every clip.
  const off = !rowFieldEditableInAny(
    targets.map((target) => ({ fields: kind.typable(target.view), row: target.entry })),
    field.key,
  );
  const reset = (): void => change(null, [field.key]);
  /** Writes a typed value; one that every score started with is no edit. */
  const write = <T extends string | number>(
    value: T,
    started: (row: R) => string | number | null,
    same: (typed: T, started: T) => boolean = (a, b) => a === b,
  ): void => {
    const own = targets.every((target) => {
      const from = started(target.entry.source);
      return from !== null && same(value, from as T);
    });
    if (own) reset();
    else change({ [field.key]: value }, []);
  };
  let control: HTMLElement;
  let below: HTMLElement | null = null;
  if (field.text !== undefined) {
    const { text } = field;
    control = textControl(kind, field, targets, (value) => write(value, text.of, text.same), reset);
  } else if (field.choice !== undefined) {
    const { choice } = field;
    control = choiceControl(kind, field, targets, anyTyped, (value) => write(value, choice.of));
  } else {
    const built = kind.picture(ctx, field, targets, change, off);
    control = built.control;
    below = built.below;
  }
  const label = el('span', { class: 'studio-row__label', text: field.label });
  const resetButton = el('button', {
    class: 'icon-btn icon-btn--sm player-reset',
    attrs: {
      type: 'button',
      'aria-label': `Reset ${field.label}`,
      'data-tip': 'Back to the starting value',
      'data-studio': `${kind.studio}-reset-${field.key}`,
    },
  });
  resetButton.append(icon('rotate-ccw', 'sm'));
  // A greyed field has no reset of its own to offer: the reset of the score clears it.
  resetButton.style.visibility = anyTyped && !off ? 'visible' : 'hidden';
  resetButton.addEventListener('click', reset);
  if (off) {
    for (const part of [
      ...control.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input'),
      resetButton,
    ]) {
      part.disabled = true;
      part.dataset.tip = OFF_TIP;
    }
  }
  const main = el('div', { class: 'studio-row studio-row--player' }, [label, control, resetButton]);
  const row = el(
    'div',
    {
      class: `studio-player-field studio-score-field${anyTyped ? ' studio-player-field--edited' : ''}${
        off ? ' studio-data--off' : ''
      }`,
      attrs: { 'data-prop': `${kind.name}:${field.key}` },
    },
    [main, below],
  );
  return off ? withTip(row, OFF_TIP) : row;
}

/**
 * The fields of the scores `selected` (of the list `all`): the name of the selection with its
 * buttons, then a row for each value a score has.
 */
export function scoreFields<R, V extends ListView<R>>(
  ctx: PanelContext,
  kind: ScoreListKind<R, V>,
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
  const several = selected.length > 1;
  const name = several ? `${selected.length} ${kind.noun.many}` : kind.nameOf(first);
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
      'aria-label': `Reset the ${several ? kind.noun.many : kind.noun.one}`,
      'data-tip': several
        ? `Reset the ${kind.noun.many}: back to their starting values`
        : `Reset the ${kind.noun.one}: back to its starting values`,
      'data-studio': `${kind.studio}-reset-row`,
    },
  });
  resetRow.append(icon('rotate-ccw', 'sm'));
  resetRow.disabled = !anyEdited;
  // Every value a score has, the greyed ones too: their own resets are off.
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
