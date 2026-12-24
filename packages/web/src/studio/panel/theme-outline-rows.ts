/**
 * The outline rows of the Theme section: the width of every letter's edge, which unfolds into the
 * groups of letters, and its colour.
 */

import { OUTLINE_GROUPS, OUTLINE_GROUP_NAMES } from '@ord/core';
import type { OutlineGroup, ThemeItem } from '@ord/core';
import { el } from '../../dom.ts';
import { colourPair, colourSwatch } from '../../ui/colour-pair.ts';
import { icon } from '../../ui/icons.ts';
import type { ThemeEdits } from '../../ui/theme-edits.ts';
import { numberControl, resetButton, switchOff, themeRow, withBack } from './theme-controls.ts';
import { MIXED_TIP, someEdge, unusedTip } from './theme-model.ts';
import type { ThemeRowModel, ThemeView } from './theme-model.ts';
import {
  COLOUR,
  GROUP_TIPS,
  WIDTH,
  colourOf,
  outlineModel,
  widthOf,
} from './theme-outline-model.ts';
import type { OutlineModel } from './theme-outline-model.ts';

/** Whether the groups are unfolded, and what unfolds them. */
export interface OutlineFold {
  readonly open: boolean;
  readonly toggle: () => void;
}

/** Whether some group has a `of` that the reset of the row above puts back. */
const editedInside = (
  rows: Parts['rows'],
  of: (group: OutlineGroup) => Readonly<ThemeItem>,
): boolean => OUTLINE_GROUPS.some((group) => rows.get(of(group).id)!.edited);

interface Parts {
  readonly view: ThemeView;
  readonly rows: ReadonlyMap<string, ThemeRowModel>;
  readonly edits: ThemeEdits;
  readonly outline: OutlineModel;
}

/** The reset of a row, when there is something for it to put back. */
function back(shown: boolean, label: string, name: string, tip: string, reset: () => void) {
  return shown ? withBack(resetButton(label, name, reset), tip) : undefined;
}

function colourField(
  model: ThemeRowModel,
  name: string,
  off: boolean,
  edits: ThemeEdits,
): Parameters<typeof colourSwatch>[0] {
  return {
    value: model.value as string | null,
    name,
    disabled: off,
    onChange: (colour) => edits.set(model.item, colour),
    onClear: () => {
      if (model.edited) edits.set(model.item, 'auto');
    },
  };
}

/** The arrow and the name of the width row: it unfolds the groups. */
function foldButton(fold: OutlineFold, inside: boolean): HTMLElement {
  const button = el(
    'button',
    {
      class: `studio-outline__fold${inside ? ' is-inside' : ''}`,
      attrs: {
        type: 'button',
        'aria-expanded': String(fold.open),
        'data-studio': 'fold-textOutline',
        'data-focus-key': 'fold-textOutline',
      },
    },
    [icon('chevron-down', 'sm'), el('span', { class: 'studio-row__label', text: WIDTH.label })],
  );
  button.addEventListener('click', fold.toggle);
  return button;
}

function widthRow({ view, rows, edits, outline }: Parts, fold: OutlineFold): HTMLElement {
  const model = rows.get(WIDTH.id)!;
  const control = numberControl(model, edits);
  control.querySelector('input')!.setAttribute('aria-label', WIDTH.label);
  if (!model.used) switchOff(control);
  return themeRow(
    foldButton(fold, outline.inside),
    `theme:${WIDTH.id}`,
    control,
    {
      tip: model.used ? outline.widthTip : unusedTip(view),
      off: !model.used,
      edited: model.edited,
      mixed: model.value === null,
    },
    back(
      model.edited || editedInside(rows, widthOf),
      `Reset ${WIDTH.label}`,
      `theme-reset-${WIDTH.id}`,
      outline.widthBack,
      () => edits.reset('textOutline'),
    ),
  );
}

function colourRow({ view, rows, edits, outline }: Parts): HTMLElement {
  const model = rows.get(COLOUR.id)!;
  const control = colourPair(
    colourField(model, 'Outline', !model.used, edits),
    `theme-${COLOUR.id}`,
  );
  if (!model.used) switchOff(control);
  const off = model.waitsFor === undefined ? unusedTip(view) : `Set ${model.waitsFor} above first.`;
  return themeRow(
    COLOUR.label,
    `theme:${COLOUR.id}`,
    control,
    {
      tip: model.used ? outline.colourTip || undefined : off,
      off: !model.used,
      edited: model.edited,
      mixed: model.value === null,
    },
    back(
      model.edited || editedInside(rows, colourOf),
      `Reset ${COLOUR.label}`,
      `theme-reset-${COLOUR.id}`,
      outline.colourBack,
      () => edits.reset('textOutlineColour'),
    ),
  );
}

/** Names the setting a control changes, for the focus and for those who look it up. */
function setting(node: HTMLElement, item: Readonly<ThemeItem>): HTMLElement {
  node.dataset.prop = `theme:${item.id}`;
  node.dataset.focusKey = `theme:${item.id}`;
  return node;
}

function groupRow(parts: Parts, group: OutlineGroup): HTMLElement {
  const { view, rows, edits, outline } = parts;
  const width = rows.get(widthOf(group).id)!;
  const colour = rows.get(colourOf(group).id)!;
  const name = OUTLINE_GROUP_NAMES[group];
  const field = setting(numberControl(width, edits), width.item);
  field.querySelector('input')!.setAttribute('aria-label', `Outline of ${name}`);
  if (!width.used) switchOff(field);
  const off = !colour.used || !someEdge(view, [width.item]);
  const label = `Outline colour of ${name}`;
  const { swatch } = colourSwatch(colourField(colour, label, off, edits));
  setting(swatch, colour.item);
  swatch.dataset.tip = `${label} · ${colour.value ?? 'Mixed'}`;
  if (off) swatch.classList.add('studio-swatch--off');
  const edited = width.edited || colour.edited;
  const differs = width.value === null || colour.value === null;
  const row = themeRow(
    name,
    null,
    el('div', { class: 'studio-outline-pair' }, [field, swatch]),
    {
      tip: width.used ? (differs ? MIXED_TIP : GROUP_TIPS[group]) : unusedTip(view),
      under: true,
      off: !width.used,
      edited,
    },
    back(
      edited,
      `Reset ${name} outline`,
      `theme-reset-outline-${group}`,
      outline.groupBack[group],
      () => edits.reset(`outlineGroup.${group}`),
    ),
  );
  row.dataset.focusKey = `theme:outline-${group}`;
  return row;
}

/** The width row, the colour row and, unfolded, the rows of the groups. */
export function outlineRows(
  view: ThemeView,
  rows: ReadonlyMap<string, ThemeRowModel>,
  edits: ThemeEdits,
  fold: OutlineFold,
): HTMLElement[] {
  const parts: Parts = { view, rows, edits, outline: outlineModel(view) };
  return [
    widthRow(parts, fold),
    colourRow(parts),
    // Under both rows: a group follows each of them for what it does not have of its own.
    ...(fold.open ? OUTLINE_GROUPS.map((group) => groupRow(parts, group)) : []),
  ];
}
