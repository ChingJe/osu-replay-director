/**
 * The pieces the rows of the Theme section are made of: the number field of an item, the row that
 * holds a control under its label, and the reset that floats over the end of the label.
 */

import { AUTO_ITEM } from '@ord/core';
import type { ThemeItem } from '@ord/core';
import { el } from '../../dom.ts';
import type { colourSwatch } from '../../ui/colour-pair.ts';
import { icon } from '../../ui/icons.ts';
import { numberField } from '../../ui/options-form.ts';
import type { ThemeEdits } from '../../ui/theme-edits.ts';
import type { ThemeRowModel } from './theme-model.ts';

/** A number row's way of showing and storing its item: the shown number is the stored one times `scale`. */
interface NumberShape {
  readonly scale: number;
  readonly unit: string;
  readonly decimals: number;
}

const SHAPES: Readonly<Record<string, NumberShape>> = {
  percent: { scale: 100, unit: '%', decimals: 0 },
  spacing: { scale: 1, unit: 'em', decimals: 2 },
  radius: { scale: 1, unit: 'px', decimals: 0 },
  degrees: { scale: 1, unit: '°', decimals: 0 },
};

/** How many pixels of a drag make a step of one, where the whole range would be too slow. */
const PER_PIXEL: Readonly<Record<string, number>> = {
  textOutline: 1 / 8,
  textShadow: 1 / 4,
  shadowDistance: 1 / 8,
  shadowBlur: 1 / 8,
};

/** The control of a number item: a field to type in or drag (a percentage shows 0–100). */
export function numberControl(model: ThemeRowModel, edits: ThemeEdits): HTMLElement {
  const item = model.item as Extract<
    ThemeItem,
    { kind: 'percent' | 'spacing' | 'radius' | 'degrees' }
  >;
  const shape = SHAPES[item.kind]!;
  const { scale, decimals } = shape;
  const low = item.min * scale;
  const high = item.max * scale;
  const factor = 10 ** decimals;
  // What the field shows is a whole number of percent (or hundredths, whole pixels); what is stored is it divided back.
  const stored = (shown: number): number =>
    Math.round(Math.min(high, Math.max(low, shown)) * factor) / factor / scale;
  const shownValue =
    typeof model.value === 'number' ? Math.round(model.value * scale * factor) / factor : null;
  const [kind] = item.id.split('.');
  const field = numberField({
    value: shownValue,
    name: `theme-${item.id}`,
    unit: shape.unit,
    step: 1 / factor,
    // A value that differs between the clips has no place to start a drag from.
    ...(model.value === null
      ? {}
      : {
          scrub: {
            perPixel: PER_PIXEL[kind!] ?? (high - low) / 240,
            min: low,
            max: high,
            decimals,
            live: (value: number) => edits.preview(item, stored(value)),
            end: () => edits.finish(item),
            cancel: () => edits.cancel(),
          },
        }),
    onCommit: (value) => edits.set(item, stored(value)),
    // An emptied field of an item a theme may lack goes back to having none.
    ...(item.optional === true
      ? {
          // What is shown stays where there is nothing of the theme's own to take away.
          onClear: () => {
            input.value = String(shownValue ?? '');
            if (model.edited && model.own) edits.set(item, AUTO_ITEM);
          },
        }
      : {}),
  });
  const input = field.querySelector('input')!;
  if (shownValue === null) input.setAttribute('placeholder', 'Mixed');
  return field;
}

/** Whether the rows behind an arrow are unfolded, and what unfolds them. */
export interface RowFold {
  readonly open: boolean;
  readonly toggle: () => void;
}

/**
 * The arrow and the name of a row that has more rows behind it, under the name `name`; `inside`:
 * one of those rows has a value of its own.
 */
export function foldButton(
  label: string,
  name: string,
  fold: RowFold,
  inside: boolean,
): HTMLElement {
  const button = el(
    'button',
    {
      class: `studio-theme__unfold${inside ? ' is-inside' : ''}`,
      attrs: {
        type: 'button',
        'aria-expanded': String(fold.open),
        'data-studio': name,
        'data-focus-key': name,
      },
    },
    [icon('chevron-down', 'sm'), el('span', { class: 'studio-row__label', text: label })],
  );
  button.addEventListener('click', fold.toggle);
  return button;
}

/** The reset of a row, when there is something for it to put back. */
export function backWhen(
  shown: boolean,
  label: string,
  name: string,
  tip: string,
  reset: () => void,
): HTMLElement | undefined {
  return shown ? withBack(resetButton(label, name, reset), tip) : undefined;
}

/** What a swatch or a colour field of an optional item takes: emptied, it has no value of its own. */
export function optionalColour(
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
      if (model.edited && model.own) edits.set(model.item, AUTO_ITEM);
    },
  };
}

/** Turns off every control in `node`: a row the style does not draw from. */
export function switchOff(node: HTMLElement): void {
  for (const control of node.querySelectorAll<HTMLInputElement | HTMLButtonElement>(
    'input, button',
  )) {
    control.disabled = true;
  }
}

/** The small button that puts back what it is beside. */
export function resetButton(label: string, name: string, onClick: () => void): HTMLButtonElement {
  const button = el(
    'button',
    {
      class: 'icon-btn icon-btn--sm',
      attrs: { type: 'button', 'aria-label': label, 'data-studio': name },
    },
    [icon('rotate-ccw', 'sm')],
  );
  button.addEventListener('click', onClick);
  return button;
}

/** The row that holds `control` under `label`; `rows` names the item its `data-prop`. */
export function themeRow(
  label: string | HTMLElement,
  prop: string | null,
  control: HTMLElement,
  options: {
    readonly tip?: string | undefined;
    readonly under?: boolean;
    readonly off?: boolean;
    readonly edited?: boolean;
    readonly mixed?: boolean;
  },
  back?: HTMLElement,
): HTMLElement {
  const name =
    typeof label === 'string' ? el('span', { class: 'studio-row__label', text: label }) : label;
  const labelCell = el('span', { class: 'studio-theme__label' }, [name, back]);
  const row = el(
    'div',
    {
      class: [
        'studio-row',
        'studio-row--theme',
        options.under === true ? 'studio-row--theme-under' : '',
        options.off === true ? 'studio-row--theme-off' : '',
        options.edited === true ? 'studio-row--edited' : '',
      ]
        .filter(Boolean)
        .join(' '),
      ...(prop === null ? {} : { attrs: { 'data-prop': prop, 'data-focus-key': prop } }),
    },
    [labelCell, control],
  );
  if (options.tip !== undefined) row.dataset.tip = options.tip;
  if (options.mixed === true) row.dataset.mixed = 'true';
  return row;
}

/** `button` with the tip `text`: it is the tooltip of the reset that floats over a label. */
export function withBack(button: HTMLButtonElement, text: string): HTMLElement {
  button.classList.add('studio-theme__back');
  button.dataset.tip = text;
  return button;
}
