/**
 * The colour controls of the inspector's Theme section: a swatch that is the colour picker (the
 * colour input lies over it, unseen) and, beside it, the colour as text. Several clips whose colours
 * differ show a dashed, empty swatch and an empty field that says `Mixed`; setting a colour sets
 * it for all of them. `onChange` gets a colour `#rrggbb` in lower case.
 */

import { el } from '../dom.ts';
import { hexColourOf, whenDone } from './options-form.ts';

/** What a colour control shows and does. */
export interface ColourControlConfig {
  /** The colour shown; null when the clips shown differ. */
  readonly value: string | null;
  /** The name of the colour for assistive technology (`Theme accent`). */
  readonly name: string;
  /** The control cannot be changed (the reason is the tooltip of the part around it). */
  readonly disabled?: boolean;
  onChange(colour: string): void;
}

/** A swatch with the colour input over it, and a way to show another colour in both. */
export interface ColourSwatch {
  readonly swatch: HTMLElement;
  readonly picker: HTMLInputElement;
  /** Shows `colour` (the swatch and the picker). */
  show(colour: string): void;
}

/**
 * The swatch that picks a colour: a click opens the system's colour picker, and the colour is
 * written when the picker is closed with a choice (`change`), which is one step.
 */
export function colourSwatch(config: ColourControlConfig, extraClass = ''): ColourSwatch {
  const picker = el('input', {
    attrs: { type: 'color', value: config.value ?? '#808080', 'aria-label': config.name },
  });
  picker.disabled = config.disabled === true;
  const swatch = el('span', { class: `studio-swatch${extraClass}` }, [picker]);
  const show = (colour: string): void => {
    swatch.classList.remove('studio-swatch--mixed');
    swatch.style.background = colour;
    picker.value = colour;
  };
  if (config.value === null) swatch.classList.add('studio-swatch--mixed');
  else swatch.style.background = config.value;
  // The swatch follows the picker while it is open; nothing is written until a colour is chosen.
  picker.addEventListener('input', () => {
    swatch.classList.remove('studio-swatch--mixed');
    swatch.style.background = picker.value;
  });
  picker.addEventListener('change', () => {
    show(picker.value);
    config.onChange(picker.value.toLowerCase());
  });
  return { swatch, picker, show };
}

/**
 * A colour and its text: the swatch and a field in which `#rgb` or `#rrggbb` is typed (written on
 * Enter or when the field is left; text that is no colour goes back to the colour shown).
 * `fieldName` is the field's `data-field`.
 */
export function colourPair(config: ColourControlConfig, fieldName: string): HTMLElement {
  const { swatch, show } = colourSwatch({ ...config, name: `${config.name} colour` });
  const field = el('input', {
    attrs: {
      type: 'text',
      value: config.value ?? '',
      maxlength: '7',
      placeholder: config.value === null ? 'Mixed' : '',
      'aria-label': `${config.name} colour as text`,
      'data-field': fieldName,
      spellcheck: 'false',
    },
  });
  field.disabled = config.disabled === true;
  const done = whenDone(field, () => {
    const colour = hexColourOf(field.value);
    // Text that is no colour goes back to the colour on show.
    if (colour === null) field.value = config.value ?? '';
    else {
      show(colour);
      field.value = colour;
      config.onChange(colour);
    }
  });
  // Typing stays in the field: the studio's keys are not shortcuts there.
  field.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key !== 'Enter') return;
    done();
    field.blur();
  });
  return el('div', { class: 'studio-colour-pair' }, [
    swatch,
    el('label', { class: 'input input--sm' }, [field]),
  ]);
}
