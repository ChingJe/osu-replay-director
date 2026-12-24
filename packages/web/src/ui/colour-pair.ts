/**
 * The colour controls of the inspector's Theme section: a swatch that is the colour picker (the
 * colour input lies over it, unseen) and, beside it, the colour as text. Several clips whose colours
 * differ show a dashed, empty swatch and an empty field that says `Mixed`; setting a colour sets
 * it for all of them. `onChange` gets a colour `#rrggbb` in lower case; with `opacity` (a fixed
 * colour of a style's option) it may be `#rrggbbaa`, and the colour picked from the swatch keeps
 * the opacity the colour has.
 */

import { el } from '../dom.ts';
import { whenDone } from './when-done.ts';

/**
 * The text of a colour written as `#rgb` or `#rrggbb` in any case, as `#rrggbb` in lower case; null
 * for any other text. With `opacity`, `#rrggbbaa` is a colour too and comes out as it is.
 */
export function hexColourOf(text: string, opacity = false): string | null {
  const found = (
    opacity ? /^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i : /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i
  ).exec(text.trim());
  if (found === null) return null;
  const digits = found[1]!.toLowerCase();
  const full = digits.length === 3 ? [...digits].map((digit) => digit + digit).join('') : digits;
  return `#${full}`;
}

/** What a colour control shows and does. */
export interface ColourControlConfig {
  /** The colour shown; null when the clips shown differ. */
  readonly value: string | null;
  /** The name of the colour for assistive technology (`Theme accent`). */
  readonly name: string;
  /** The control cannot be changed (the reason is the tooltip of the part around it). */
  readonly disabled?: boolean;
  /** The colour may carry an opacity (`#rrggbbaa`); off: the colour is `#rrggbb`. */
  readonly opacity?: boolean;
  /**
   * With a null value: the value is not set rather than differing. The field says `label`, and the
   * swatch shows `swatch` (null: there is no one colour to show).
   */
  readonly unset?: { readonly label: string; readonly swatch: string | null };
  onChange(colour: string): void;
}

/** A swatch with the colour input over it, and a way to show another colour in both. */
export interface ColourSwatch {
  readonly swatch: HTMLElement;
  readonly picker: HTMLInputElement;
  /** Shows `colour` (the swatch and the picker). */
  show(colour: string): void;
  /** Sets the opacity (`aa`, or empty for none) that a colour picked from the swatch keeps. */
  keepOpacity(digits: string): void;
}

/**
 * The swatch that picks a colour: a click opens the system's colour picker, and the colour is
 * written when the picker is closed with a choice (`change`), which is one step.
 */
export function colourSwatch(config: ColourControlConfig, extraClass = ''): ColourSwatch {
  const colour = config.value ?? config.unset?.swatch ?? null;
  const shown = colour ?? '#808080';
  // The picker has the colour alone; the opacity is kept beside it.
  let opacity = config.opacity === true && shown.length === 9 ? shown.slice(7) : '';
  const picker = el('input', {
    attrs: { type: 'color', value: shown.slice(0, 7), 'aria-label': config.name },
  });
  picker.disabled = config.disabled === true;
  const swatch = el('span', { class: `studio-swatch${extraClass}` }, [picker]);
  const show = (colour: string): void => {
    swatch.classList.remove('studio-swatch--mixed');
    swatch.style.background = colour;
    picker.value = colour.slice(0, 7);
  };
  if (colour === null) swatch.classList.add('studio-swatch--mixed');
  else swatch.style.background = colour;
  // The swatch follows the picker while it is open; nothing is written until a colour is chosen.
  picker.addEventListener('input', () => {
    swatch.classList.remove('studio-swatch--mixed');
    swatch.style.background = `${picker.value}${opacity}`;
  });
  picker.addEventListener('change', () => {
    show(`${picker.value}${opacity}`);
    config.onChange(`${picker.value.toLowerCase()}${opacity}`);
  });
  return {
    swatch,
    picker,
    show,
    keepOpacity: (digits) => {
      opacity = digits;
    },
  };
}

/** The swatch and the text field of a colour, to be put in a row (see {@link colourPair}). */
export function colourControls(
  config: ColourControlConfig,
  fieldName: string,
): { swatch: HTMLElement; field: HTMLElement } {
  const opacity = config.opacity === true;
  const { swatch, show, keepOpacity } = colourSwatch({ ...config, name: `${config.name} colour` });
  const field = el('input', {
    attrs: {
      type: 'text',
      value: config.value ?? '',
      maxlength: opacity ? '9' : '7',
      placeholder: config.value === null ? (config.unset?.label ?? 'Mixed') : '',
      'aria-label': `${config.name} colour as text`,
      'data-field': fieldName,
      spellcheck: 'false',
    },
  });
  field.disabled = config.disabled === true;
  const done = whenDone(field, () => {
    const colour = hexColourOf(field.value, opacity);
    // Text that is no colour goes back to the colour on show.
    if (colour === null) field.value = config.value ?? '';
    else {
      show(colour);
      keepOpacity(colour.length === 9 ? colour.slice(7) : '');
      field.value = colour;
      if (!opacity || colour !== config.value) config.onChange(colour);
    }
  });
  // Typing stays in the field: the studio's keys are not shortcuts there.
  field.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key !== 'Enter') return;
    done();
    field.blur();
  });
  return { swatch, field: el('label', { class: 'input input--sm' }, [field]) };
}

/**
 * A colour and its text: the swatch and a field in which `#rgb` or `#rrggbb` is typed (`#rrggbbaa`
 * with `opacity`; written on Enter or when the field is left; text that is no colour goes back to
 * the colour shown). `fieldName` is the field's `data-field`.
 */
export function colourPair(config: ColourControlConfig, fieldName: string): HTMLElement {
  const { swatch, field } = colourControls(config, fieldName);
  return el('div', { class: 'studio-colour-pair' }, [swatch, field]);
}
