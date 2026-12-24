/**
 * The Inspector's Theme section: every item of a component theme that something draws from, for one
 * clip, several clips selected together, or the thumbnail. It folds whole: folded it is one heading
 * (the arrow, `Theme`, the name of the built-in theme it is based on, a swatch that sets the accent,
 * and a reset); open it lists `Based on` and the items in three groups. A row a style does not draw
 * from is greyed out (its value stays); a row edited since the theme was copied has its label in the
 * accent colour and a reset that shows when the row is hovered or has the focus. What a change does
 * (which history step) is the caller's: the section tells it through `ThemeEdits`.
 */

import { AUTO_ITEM, FONT_IDS, PLATES, themeItemOf } from '@ord/core';
import type { BuiltinThemeId, ThemeItem, ThemeItemId } from '@ord/core';
import { el } from '../../dom.ts';
import { colourPair, colourSwatch } from '../../ui/colour-pair.ts';
import { icon } from '../../ui/icons.ts';
import { FONT_LABELS, numberField } from '../../ui/options-form.ts';
import { Select } from '../../ui/select.ts';
import { createSwitch } from '../../ui/switch.ts';
import type { ThemeEdits } from '../../ui/theme-edits.ts';
import type { StyleFolds } from '../style/style-fold.ts';
import {
  BASE_CHOICES,
  MIXED_TIP,
  baseModel,
  backTip,
  headModel,
  sharedValue,
  themeRows,
  unusedTip,
} from './theme-model.ts';
import type { ThemeRowModel, ThemeView } from './theme-model.ts';

/** Where the open or folded state of the section is kept (the style picker's folds, same place). */
const THEME_FOLD_KEY = 'theme';

/** What the section is made from. */
export interface ThemeSectionInput extends ThemeView {
  readonly folds: StyleFolds;
  readonly edits: ThemeEdits;
}

/** What a few rows say about themselves. */
const ITEM_TIPS: Readonly<Record<string, string>> = {
  plate: 'The plate behind HUD widgets',
  'card.plate': 'The plate of cards',
};

/** The accent: the one item the heading's swatch sets. */
const ACCENT: Readonly<ThemeItem> = themeItemOf('accent')!;

const PLATE_LABELS: Readonly<Record<string, string>> = {
  solid: 'Solid',
  outline: 'Outline',
  none: 'None',
};

/** The judgement colours, in the order of their swatches: what is written on one and how it is named. */
const JUDGEMENTS = [
  { id: 'judgement.great', short: '300', name: 'Great (300)' },
  { id: 'judgement.ok', short: '100', name: 'Ok (100)' },
  { id: 'judgement.meh', short: '50', name: 'Meh (50)' },
  { id: 'judgement.miss', short: 'Miss', name: 'Miss' },
] as const;

/** The colour of the writing on a swatch of `colour`: dark on a light colour, light on a dark one. */
function inkOn(colour: string): string {
  const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(colour.slice(at, at + 2), 16) / 255);
  const linear = (value: number): number =>
    value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  const luminance = 0.2126 * linear(r!) + 0.7152 * linear(g!) + 0.0722 * linear(b!);
  return luminance > 0.4 ? '#0c0c0e' : '#ffffff';
}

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
};

/** Where a step or a drag starts from where the theme has no number, and how far a drag goes. */
const FROM_AUTO: Readonly<Record<string, { readonly start: number; readonly perPixel: number }>> = {
  textOutline: { start: 8, perPixel: 1 / 8 },
};

/** The control of a number item: a field to type in or drag (a percentage shows 0–100). */
function numberControl(model: ThemeRowModel, edits: ThemeEdits): HTMLElement {
  const item = model.item as Extract<ThemeItem, { kind: 'percent' | 'spacing' | 'radius' }>;
  const shape = SHAPES[item.kind]!;
  const { scale, decimals } = shape;
  const low = item.min * scale;
  const high = item.max * scale;
  const factor = 10 ** decimals;
  // What the field shows is a whole number of percent (or hundredths, whole pixels); what is stored is it divided back.
  const stored = (shown: number): number =>
    Math.round(Math.min(high, Math.max(low, shown)) * factor) / factor / scale;
  const auto = model.value === AUTO_ITEM ? FROM_AUTO[item.id] : undefined;
  const shownValue =
    typeof model.value === 'number' ? Math.round(model.value * scale * factor) / factor : null;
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
            perPixel: auto?.perPixel ?? (high - low) / 240,
            ...(auto === undefined ? {} : { read: () => auto.start }),
            min: low,
            max: high,
            decimals,
            live: (value: number) => edits.preview(item, stored(value)),
            end: () => edits.finish(item),
            cancel: () => edits.cancel(),
          },
        }),
    onCommit: (value) => edits.set(item, stored(value)),
  });
  const input = field.querySelector('input')!;
  if (shownValue === null) input.setAttribute('placeholder', auto === undefined ? 'Mixed' : 'Auto');
  if (auto !== undefined) {
    // The browser would step an empty field from 0.
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      event.preventDefault();
      edits.set(item, stored(auto.start + (event.key === 'ArrowUp' ? 1 : -1) / factor));
    });
  }
  return field;
}

/** The control of a font item. */
function fontControl(model: ThemeRowModel, edits: ThemeEdits): HTMLElement {
  return new Select<string>({
    label: model.item.label,
    name: `theme-${model.item.id}`,
    small: true,
    options: FONT_IDS.map((font) => ({ value: font, label: FONT_LABELS[font] })),
    value: model.value as string | null,
    emptyLabel: 'Mixed',
    onChange: (font) => {
      if (font !== model.value) edits.set(model.item, font);
    },
  }).element;
}

/** The control of a plate item. */
function plateControl(model: ThemeRowModel, edits: ThemeEdits): HTMLElement {
  return new Select<string>({
    label: model.item.label,
    name: `theme-${model.item.id}`,
    small: true,
    options: PLATES.map((plate) => ({ value: plate, label: PLATE_LABELS[plate] ?? plate })),
    value: model.value as string | null,
    emptyLabel: 'Mixed',
    onChange: (plate) => {
      if (plate !== model.value) edits.set(model.item, plate);
    },
  }).element;
}

/** The four swatches of the judgement colours, each its own item (`data-prop`), each greyed on its own. */
function judgementControl(
  rows: ReadonlyMap<string, ThemeRowModel>,
  view: ThemeView,
  edits: ThemeEdits,
): HTMLElement {
  return el(
    'div',
    { class: 'studio-judgements' },
    JUDGEMENTS.map((entry) => {
      const model = rows.get(entry.id)!;
      const { swatch } = colourSwatch(
        {
          value: model.value as string | null,
          name: `${entry.name} colour`,
          disabled: !model.used,
          onChange: (colour) => edits.set(model.item, colour),
        },
        ' studio-swatch--judgement',
      );
      swatch.append(el('span', { text: entry.short }));
      swatch.style.color = model.value === null ? '' : inkOn(model.value as string);
      swatch.dataset.prop = `theme:${entry.id}`;
      swatch.dataset.focusKey = `theme:${entry.id}`;
      swatch.dataset.tip = `${entry.name} · ${model.value ?? 'Mixed'}${model.used ? '' : ` · ${unusedTip(view)}`}`;
      if (!model.used) swatch.classList.add('studio-swatch--off');
      return swatch;
    }),
  );
}

/** The control of an item of any other kind; `surface` is what an unset colour is shown as. */
function controlOf(model: ThemeRowModel, surface: string | null, edits: ThemeEdits): HTMLElement {
  const { item } = model;
  switch (item.kind) {
    case 'colour':
      return colourPair(
        {
          value: model.value === AUTO_ITEM ? null : (model.value as string | null),
          ...(model.value === AUTO_ITEM ? { unset: { label: 'Auto', swatch: surface } } : {}),
          name: item.label,
          disabled: !model.used,
          onChange: (colour) => edits.set(item, colour),
        },
        `theme-${item.id}`,
      );
    case 'percent':
    case 'spacing':
    case 'radius':
      return numberControl(model, edits);
    case 'font':
      return fontControl(model, edits);
    case 'plate':
      return plateControl(model, edits);
    case 'toggle':
      return createSwitch({
        label: item.label,
        name: `theme-${item.id}`,
        stateText: { on: 'On', off: 'Off' },
        checked: model.value === true,
        mixed: model.value === null,
        onChange: (on) => edits.set(item, on),
      });
  }
}

/** Turns off every control in `node`: a row the style does not draw from. */
function switchOff(node: HTMLElement): void {
  for (const control of node.querySelectorAll<HTMLInputElement | HTMLButtonElement>(
    'input, button',
  )) {
    control.disabled = true;
  }
}

/** The small button that puts back what it is beside. */
function resetButton(label: string, name: string, onClick: () => void): HTMLButtonElement {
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
function themeRow(
  label: string,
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
  const labelCell = el('span', { class: 'studio-theme__label' }, [
    el('span', { class: 'studio-row__label', text: label }),
    back,
  ]);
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

/** The row of one item (the judgement colours are one row of four swatches). */
function itemRow(model: ThemeRowModel, view: ThemeView, edits: ThemeEdits): HTMLElement {
  const { item } = model;
  const backText = backTip(view.themes);
  const back = (): HTMLElement =>
    withBack(
      resetButton(`Reset ${item.label}`, `theme-reset-${item.id}`, () => edits.reset(item.id as ThemeItemId)),
      backText,
    );
  const surface = sharedValue(view.themes, themeItemOf('surface')!) as string | null;
  const control = controlOf(model, surface, edits);
  if (!model.used) switchOff(control);
  const off = model.waitsFor === undefined ? unusedTip(view) : `Set ${model.waitsFor} above first.`;
  const tip = !model.used ? off : model.value === null ? MIXED_TIP : ITEM_TIPS[item.id];
  return themeRow(
    item.label,
    `theme:${item.id}`,
    control,
    {
      tip,
      under: item.under !== undefined,
      off: !model.used,
      edited: model.edited,
      mixed: model.value === null,
    },
    model.edited ? back() : undefined,
  );
}

/** `button` with the tip `text`: it is the tooltip of the reset that floats over a label. */
function withBack(button: HTMLButtonElement, text: string): HTMLElement {
  button.classList.add('studio-theme__back');
  button.dataset.tip = text;
  return button;
}

/** The Judgements row: four swatches; edited and greyed as the four are. */
function judgementsRow(
  rows: ReadonlyMap<string, ThemeRowModel>,
  view: ThemeView,
  edits: ThemeEdits,
): HTMLElement {
  const models = JUDGEMENTS.map((entry) => rows.get(entry.id)!);
  const used = models.some((model) => model.used);
  const edited = models.filter((model) => model.edited);
  const backText = backTip(view.themes);
  const back =
    edited.length === 0
      ? undefined
      : withBack(
          resetButton('Reset Judgements', 'theme-reset-judgements', () =>
            edits.reset('judgements'),
          ),
          backText,
        );
  // The row has no `data-prop`: each of its four swatches is the setting it changes.
  return themeRow(
    'Judgements',
    null,
    judgementControl(rows, view, edits),
    { tip: used ? undefined : unusedTip(view), off: !used, edited: edited.length > 0 },
    back,
  );
}

/** The `Based on` row: the built-in theme the themes started from, and a way to take another whole. */
function basedOnRow(view: ThemeView, edits: ThemeEdits): HTMLElement {
  const base = baseModel(view.themes);
  const select = new Select<BuiltinThemeId>({
    label: 'Based on',
    name: 'theme-base',
    small: true,
    options: BASE_CHOICES,
    value: base.kind === 'builtin' ? base.id : null,
    emptyLabel: base.kind === 'mixed' ? 'Mixed' : 'Other',
    onChange: (id) => {
      // Choosing the theme it is based on does nothing: the reset puts its values back.
      if (base.kind !== 'builtin' || base.id !== id) edits.setBase(id);
    },
  });
  const row = themeRow('Based on', 'theme:base', select.element, {
    tip: 'The built-in theme this one started from. Choosing one gives every item of it.',
  });
  if (base.kind === 'mixed') row.dataset.mixed = 'true';
  return row;
}

/** A small heading of a group of rows (a label only, it does not fold). */
function groupHeading(text: string): HTMLElement {
  return el('div', { class: 'studio-sec studio-sec--sub studio-sec--group', text });
}

const GROUPS = [
  { section: 'colours', title: 'Colours' },
  { section: 'type', title: 'Type' },
  { section: 'plates', title: 'Plates' },
] as const;

/** The rows of the open section: `Based on`, then the three groups. */
function openRows(view: ThemeView, edits: ThemeEdits): HTMLElement[] {
  const rows = themeRows(view);
  const parts: HTMLElement[] = [basedOnRow(view, edits)];
  for (const group of GROUPS) {
    parts.push(groupHeading(group.title));
    for (const model of rows.values()) {
      if (model.item.section !== group.section || model.item.group !== undefined) continue;
      // The four judgement colours are one row, at the place of the first.
      if (model.item.id.startsWith('judgement.')) {
        if (model.item.id === 'judgement.great') parts.push(judgementsRow(rows, view, edits));
        continue;
      }
      parts.push(itemRow(model, view, edits));
    }
  }
  return parts;
}

/**
 * The heading: the arrow (a button that folds the section) and `Theme`; folded, the name of the
 * theme it is based on and the accent's swatch; on the right the reset of the whole theme.
 */
function heading(
  view: ThemeView,
  edits: ThemeEdits,
  open: boolean,
  toggle: () => void,
): HTMLElement {
  const model = headModel(view);
  const fold = el(
    'button',
    {
      class: 'studio-theme__fold',
      attrs: {
        type: 'button',
        'aria-expanded': String(open),
        'aria-label': model.ariaLabel,
        'data-studio': 'fold-theme',
      },
    },
    [icon('chevron-down', 'sm'), el('span', { text: 'Theme' })],
  );
  fold.addEventListener('click', toggle);
  const parts: (HTMLElement | null)[] = [fold];
  if (!open) {
    const name = el('span', {
      class: `studio-theme__name${model.edited ? ' is-edited' : ''}${model.base.kind === 'mixed' ? ' is-mixed' : ''}`,
      text: model.base.label,
      attrs: { 'data-studio': 'theme-name', 'data-tip': model.nameTip },
    });
    parts.push(name, el('span', { class: 'studio-theme__grow' }));
    const { swatch } = colourSwatch(
      {
        value: model.accent,
        name: 'Theme accent',
        disabled: !model.accentUsed,
        onChange: (colour) => edits.set(ACCENT, colour),
      },
      ' studio-swatch--head',
    );
    swatch.dataset.prop = 'theme:accent';
    swatch.dataset.focusKey = 'theme:accent';
    swatch.dataset.studio = 'theme-swatch';
    swatch.dataset.tip = model.accentTip;
    if (!model.accentUsed) swatch.classList.add('studio-swatch--off');
    parts.push(swatch);
  } else parts.push(el('span', { class: 'studio-theme__grow' }));
  const reset = resetButton('Reset the theme', 'theme-reset', () => edits.reset(null));
  reset.disabled = model.resetDisabled;
  // The tip is on a wrapper: a disabled button takes no pointer, and says why it is off.
  parts.push(
    el('span', { class: 'studio-theme__reset', attrs: { 'data-tip': model.resetTip } }, [reset]),
  );
  return el(
    'div',
    { class: 'studio-sec studio-sec--theme', attrs: { 'data-studio': 'theme-heading' } },
    parts,
  );
}

/**
 * The Theme section of the themes in `input`: folded to its heading by default (the user's choice
 * is kept with the style picker's folds, under the key `theme`). It draws itself again when it is
 * folded or opened.
 */
export function themeSection(input: ThemeSectionInput): HTMLElement {
  const root = el('div', { attrs: { 'data-studio': 'theme-section' } });
  const draw = (): void => {
    const open = input.folds.isOpen(THEME_FOLD_KEY, false);
    const toggle = (): void => {
      input.folds.setOpen(THEME_FOLD_KEY, !open);
      draw();
    };
    root.replaceChildren(
      heading(input, input.edits, open, toggle),
      ...(open ? openRows(input, input.edits) : []),
    );
  };
  draw();
  return root;
}
