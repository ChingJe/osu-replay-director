/**
 * The shadow rows of the Theme section: the strength of the letters' shadow, which unfolds into its
 * distance, blur, angle and colour.
 */

import { AUTO_ITEM, themeItemValue, themeResetItems } from '@ord/core';
import type { ThemeItem, ThemeItemId } from '@ord/core';
import { colourPair } from '../../ui/colour-pair.ts';
import type { ThemeEdits } from '../../ui/theme-edits.ts';
import {
  backWhen,
  foldButton,
  numberControl,
  optionalColour,
  switchOff,
  themeRow,
} from './theme-controls.ts';
import type { RowFold } from './theme-controls.ts';
import { MIXED_TIP, backTip, rowValue, unusedTip } from './theme-model.ts';
import type { ThemeRowModel, ThemeView } from './theme-model.ts';

const STRENGTH_TIP = 'The shadow the letters cast; until you set it, each style’s own';

/** A detail's value as the tip of the folded row says it. */
function said(item: Readonly<ThemeItem>, value: unknown): string {
  if (value === null) return 'Mixed';
  if (item.kind === 'percent') return `${Math.round((value as number) * 100)} %`;
  return item.kind === 'degrees' ? `${value as number}°` : String(value);
}

/** The details some theme has a value of its own for, each with what it shows. */
function changed(view: ThemeView, details: readonly ThemeItem[]): string {
  return details
    .filter((item) => view.themes.some((theme) => themeItemValue(theme, item) !== AUTO_ITEM))
    .map((item) => `${item.label} ${said(item, rowValue(view, item))}`)
    .join(', ');
}

/** What a row says when it has nothing of its own to say. */
function tipOf(view: ThemeView, model: ThemeRowModel, own?: string): string | undefined {
  if (model.waitsFor !== undefined) return `Set ${model.waitsFor} above first.`;
  if (!model.used) return unusedTip(view);
  return model.value === null ? MIXED_TIP : own;
}

function detailRow(view: ThemeView, model: ThemeRowModel, edits: ThemeEdits): HTMLElement {
  const { item } = model;
  const control =
    item.kind === 'colour'
      ? colourPair(optionalColour(model, item.label, !model.used, edits), `theme-${item.id}`)
      : numberControl(model, edits);
  control.querySelector('input')!.setAttribute('aria-label', item.label);
  if (!model.used) switchOff(control);
  return themeRow(
    item.label,
    `theme:${item.id}`,
    control,
    {
      tip: tipOf(view, model),
      under: true,
      off: !model.used,
      edited: model.edited,
      mixed: model.value === null,
    },
    backWhen(
      model.edited,
      `Reset ${item.label}`,
      `theme-reset-${item.id}`,
      backTip(view.themes),
      () => edits.reset(item.id as ThemeItemId),
    ),
  );
}

/** The strength row and, unfolded, the rows of the shadow's parts. */
export function shadowRows(
  view: ThemeView,
  rows: ReadonlyMap<string, ThemeRowModel>,
  edits: ThemeEdits,
  fold: RowFold,
): HTMLElement[] {
  const [strength, ...details] = themeResetItems('textShadow').items;
  const model = rows.get(strength!.id)!;
  const models = details.map((item) => rows.get(item.id)!);
  const inside = changed(view, details);
  const control = numberControl(model, edits);
  control.querySelector('input')!.setAttribute('aria-label', model.item.label);
  if (!model.used) switchOff(control);
  const back = backTip(view.themes);
  const row = themeRow(
    foldButton(model.item.label, `fold-${model.item.id}`, fold, inside !== ''),
    `theme:${model.item.id}`,
    control,
    {
      tip: tipOf(view, model, inside || STRENGTH_TIP),
      off: !model.used,
      edited: model.edited,
      mixed: model.value === null,
    },
    backWhen(
      model.edited || models.some((detail) => detail.edited),
      `Reset ${model.item.label}`,
      `theme-reset-${model.item.id}`,
      inside === '' ? back : `${back}, with the rows behind the arrow`,
      () => edits.reset('textShadow'),
    ),
  );
  return [row, ...(fold.open ? models.map((detail) => detailRow(view, detail, edits)) : [])];
}
