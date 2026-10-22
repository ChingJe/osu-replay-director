/**
 * The appearance dialog: the theme, the layout options (list style, side of the detail panel,
 * curved banner list) and the page background's blur and dim for the theme in use. Every
 * change applies at once (the dialog leaves the page visible behind it) and is reported to be
 * remembered.
 */

import { el } from '../dom.ts';
import {
  currentBackdrop,
  withBackdrop,
  withDefaultBackdrop,
  withThemeLayout,
} from './appearance.ts';
import { openDialog } from './dialog.ts';
import { Segmented } from './segmented.ts';
import { createSwitch } from './switch.ts';
import { BACKDROP_LIMITS } from './themes.ts';
import type {
  AppearanceSettings,
  BackdropSettings,
  DetailSide,
  ListStyle,
  ThemeId,
} from './themes.ts';

const THEME_OPTIONS: readonly { value: ThemeId; label: string }[] = [
  { value: 'a', label: 'A · Lazer' },
  { value: 'b', label: 'B · Tool' },
  { value: 'c', label: 'C · Monitor' },
];
const LIST_OPTIONS: readonly { value: ListStyle; label: string }[] = [
  { value: 'rows', label: 'Rows' },
  { value: 'banners', label: 'Banners' },
  { value: 'grid', label: 'Grid' },
];
const SIDE_OPTIONS: readonly { value: DetailSide; label: string }[] = [
  { value: 'left', label: 'Left' },
  { value: 'right', label: 'Right' },
];

/** One labelled slider of the backdrop settings. */
function backdropSlider(
  key: keyof BackdropSettings,
  label: string,
  unit: string,
  onInput: (value: number) => void,
): { row: HTMLElement; set(value: number): void } {
  const id = `appearance-${key}`;
  const limits = BACKDROP_LIMITS[key];
  const input = el('input', {
    class: 'slider',
    attrs: {
      type: 'range',
      id,
      min: String(limits.min),
      max: String(limits.max),
      step: '1',
      'data-appearance': key,
    },
  });
  const output = el('output', { class: 'appearance__value num', attrs: { for: id } });
  const set = (value: number): void => {
    input.value = String(value);
    output.textContent = `${value}${unit}`;
    const share = ((value - limits.min) / (limits.max - limits.min)) * 100;
    input.style.setProperty('--fill', `${share}%`);
  };
  input.addEventListener('input', () => onInput(Number(input.value)));
  const row = el('div', { class: 'appearance__row' }, [
    el('label', { text: label, attrs: { for: id } }),
    input,
    output,
  ]);
  return { row, set };
}

/** Opens the dialog on `appearance`; `onChange` gets every change as it is made. */
export function openAppearanceDialog(options: {
  appearance: AppearanceSettings;
  onChange(next: AppearanceSettings): void;
}): void {
  let appearance = options.appearance;
  const { body, footer, close } = openDialog({
    title: 'Appearance',
    name: 'appearance',
    size: 'sm',
  });
  body.closest('dialog')?.classList.add('dialog--see-through');

  const change = (next: AppearanceSettings): void => {
    appearance = next;
    render();
    options.onChange(appearance);
  };

  const theme = new Segmented<ThemeId>({
    label: 'Theme',
    name: 'theme',
    options: THEME_OPTIONS,
    value: appearance.theme,
    onChange: (value) => change({ ...appearance, theme: value }),
  });
  const listStyle = new Segmented<ListStyle>({
    label: 'List style',
    name: 'list-style',
    options: LIST_OPTIONS,
    value: appearance.listStyle,
    onChange: (value) => change({ ...appearance, listStyle: value }),
  });
  const detailSide = new Segmented<DetailSide>({
    label: 'Detail panel',
    name: 'detail-side',
    options: SIDE_OPTIONS,
    value: appearance.detailSide,
    onChange: (value) => change({ ...appearance, detailSide: value }),
  });
  const arc = createSwitch({
    label: 'Curved banner list',
    checked: appearance.arc,
    name: 'arc',
    onChange: (value) => change({ ...appearance, arc: value }),
  });
  const pairing = el('button', {
    class: 'btn btn--sm btn--ghost',
    attrs: { type: 'button', 'data-appearance': 'pairing' },
    text: "Use the theme's layout",
  });
  pairing.addEventListener('click', () => change(withThemeLayout(appearance)));

  const blur = backdropSlider('blur', 'Blur', ' px', (value) =>
    change(withBackdrop(appearance, { blur: value })),
  );
  const dim = backdropSlider('dim', 'Dim', '%', (value) =>
    change(withBackdrop(appearance, { dim: value })),
  );
  const backgroundHeading = el('div', { class: 'section-label' });
  const resetBackground = el('button', {
    class: 'btn btn--sm btn--ghost',
    attrs: { type: 'button', 'data-appearance': 'reset-backdrop' },
    text: 'Reset',
  });
  resetBackground.addEventListener('click', () => change(withDefaultBackdrop(appearance)));

  const arcRow = el('div', { class: 'appearance__field' }, [arc]);

  function render(): void {
    theme.setValue(appearance.theme);
    listStyle.setValue(appearance.listStyle);
    detailSide.setValue(appearance.detailSide);
    // The switch reads its state from aria-checked, so setting it is enough.
    arc.querySelector('[role="switch"]')?.setAttribute('aria-checked', String(appearance.arc));
    const label = THEME_OPTIONS.find((option) => option.value === appearance.theme)!.label;
    backgroundHeading.textContent = `Page background · theme ${label}`;
    const backdrop = currentBackdrop(appearance);
    blur.set(backdrop.blur);
    dim.set(backdrop.dim);
  }

  body.append(
    el('div', { class: 'appearance' }, [
      el('div', { class: 'section-label', text: 'Theme' }),
      theme.element,
      el('div', { class: 'appearance__head' }, [
        el('div', { class: 'section-label', text: 'Layout' }),
        pairing,
      ]),
      el('div', { class: 'appearance__field' }, [
        el('span', { class: 'appearance__label', text: 'List' }),
        listStyle.element,
      ]),
      el('div', { class: 'appearance__field' }, [
        el('span', { class: 'appearance__label', text: 'Details' }),
        detailSide.element,
      ]),
      arcRow,
      el('div', { class: 'appearance__head' }, [backgroundHeading, resetBackground]),
      blur.row,
      dim.row,
    ]),
  );
  const done = el('button', { class: 'btn btn--primary', attrs: { type: 'button' }, text: 'Done' });
  done.addEventListener('click', close);
  footer.append(done);
  render();
}
