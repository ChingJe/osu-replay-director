/**
 * The inspector's form of a style's options, made from the style's option schema (core's
 * `OptionSpec`): a number is a slider with a field; a colour is a theme role or a colour of its
 * own, shown by a swatch; a choice of up to three short labels is a segmented control, and any
 * other choice a select; a boolean is a switch (On or Off); a text or a template is a text
 * field; a font is a select of the theme's roles and the shipped fonts; a file of the library
 * (`asset`) is a picker: a thumbnail, the file's name, "Choose…" (the main process's open
 * dialog) and "Remove". A long text (the text the user adds) is a text area. A new style needs
 * no code here.
 */

import { FONT_IDS, FONT_ROLES, isEnabled } from '@ord/core';
import type { AssetType, OptionSpec, OptionValue, OptionValues } from '@ord/core';
import { el } from '../dom.ts';
import { Segmented } from './segmented.ts';
import { Select } from './select.ts';
import { createSwitch } from './switch.ts';
import { attachScrub } from './number-scrub.ts';
import type { ScrubConfig } from './number-scrub.ts';

/**
 * A form row: a label and its control. `prop` names the setting the control changes
 * (`data-prop`): the inspector's rows all have one, and an end-to-end test checks each against the
 * catalogue of the settings of a clip.
 */
export function formRow(label: string, control: HTMLElement, prop?: string): HTMLElement {
  return el(
    'div',
    { class: 'studio-row', ...(prop === undefined ? {} : { attrs: { 'data-prop': prop } }) },
    [el('span', { class: 'studio-row__label', text: label }), control],
  );
}

/**
 * Calls `commit` when the user is done with `field` (it lost the focus, the browser told of a
 * change, or the caller calls the function returned, on Enter) and its text is not the one last
 * committed or drawn. The browser's change event alone would miss text the inspector gave back to a field drawn again while it was typed in (it does
 * not report a value set by the page), and would leave it uncommitted.
 */
function whenDone(field: HTMLInputElement | HTMLTextAreaElement, commit: () => void): () => void {
  let last = field.value;
  const done = (): void => {
    // A field drawn over (its text given to the field that replaced it) commits nothing. The
    // browser tells it of the lost focus before it is out of the page, so it is marked
    // (`keepTyping`) as well.
    if (!field.isConnected || 'replaced' in field.dataset || field.value === last) return;
    last = field.value;
    commit();
  };
  field.addEventListener('change', done);
  field.addEventListener('blur', done);
  return done;
}

/**
 * A number field; `onCommit` gets a finite number when the user leaves it or presses Enter. With
 * `scrub` the field can also be dragged sideways to change its value (see `number-scrub.ts`).
 */
export function numberField(config: {
  /** The number shown; null leaves the field empty (a value that is not set). */
  readonly value: number | null;
  readonly name: string;
  readonly prefix?: string;
  readonly unit?: string;
  readonly step?: number;
  readonly scrub?: ScrubConfig;
  onCommit(value: number): void;
  /** The user emptied the field (for a value that may be unset). */
  onClear?(): void;
}): HTMLElement {
  const input = el('input', {
    attrs: {
      type: 'number',
      step: String(config.step ?? 1),
      value: config.value === null ? '' : String(Math.round(config.value * 100) / 100),
      'aria-label': config.name,
      'data-field': config.name,
    },
  });
  whenDone(input, () => {
    const value = input.valueAsNumber;
    if (Number.isFinite(value)) config.onCommit(value);
    else if (input.value === '') config.onClear?.();
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') input.blur();
  });
  if (config.scrub !== undefined) attachScrub(input, config.scrub, config.onCommit);
  return el('label', { class: 'input input--sm studio-num' }, [
    config.prefix ? el('span', { class: 'studio-num__prefix', text: config.prefix }) : null,
    input,
    config.unit ? el('span', { class: 'studio-num__unit', text: config.unit }) : null,
  ]);
}

/** `value` within `min`–`max`, on a step of `step` from `min`. */
function onStep(value: number, min: number, max: number, step: number): number {
  const stepped = min + Math.round((value - min) / step) * step;
  // Without the float's error of the step (0.15, not 0.15000000000000002).
  return Math.min(max, Math.max(min, Math.round(stepped * 1e6) / 1e6));
}

/**
 * A slider with its number field. The slider's value shows live (`live`) and is kept when let go
 * (`commit`); a number typed is kept within the range, on a step. `scale` shows the value that
 * many times in the field (100 shows 0–1 as a percent).
 */
export function rangeControl(config: {
  /** The slider's accessible name. */
  readonly label: string;
  /** The number field's name (`data-field`). */
  readonly name: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly unit?: string;
  readonly scale?: number;
  /** More attributes of the slider (for tests). */
  readonly attrs?: Readonly<Record<string, string>>;
  live?(value: number): void;
  commit(value: number): void;
}): HTMLElement {
  const { min, max, step } = config;
  const scale = config.scale ?? 1;
  const slider = el('input', {
    class: 'slider',
    attrs: {
      type: 'range',
      min: String(min),
      max: String(max),
      step: String(step),
      value: String(config.value),
      'aria-label': config.label,
      ...config.attrs,
    },
  });
  const fill = (): void =>
    slider.style.setProperty('--fill', `${((slider.valueAsNumber - min) / (max - min)) * 100}%`);
  fill();
  slider.addEventListener('input', () => {
    fill();
    config.live?.(slider.valueAsNumber);
  });
  slider.addEventListener('change', () => config.commit(slider.valueAsNumber));
  // A drag across about 300 pixels covers the whole range; a value is kept on the slider's step.
  const decimals = Math.max(0, Math.ceil(-Math.log10(step * scale)) + 1);
  const field = numberField({
    value: config.value * scale,
    name: config.name,
    step: step * scale,
    ...(config.unit === undefined ? {} : { unit: config.unit }),
    scrub: {
      perPixel: ((max - min) * scale) / 300,
      min: min * scale,
      max: max * scale,
      decimals,
      live: (next) => {
        const value = onStep(next / scale, min, max, step);
        slider.value = String(value);
        fill();
        config.live?.(value);
      },
      end: (next) => config.commit(onStep(next / scale, min, max, step)),
    },
    onCommit: (next) => config.commit(onStep(next / scale, min, max, step)),
  });
  return el('div', { class: 'studio-slider' }, [slider, field]);
}

/** What owns the theme whose roles a colour option picks from: a clip, or the thumbnail. */
export type ThemeOwner = 'clip' | 'thumbnail';

/** The choices of a colour option: the owner's theme roles, and a colour of the user's own. */
export function colourRoles(owner: ThemeOwner) {
  const whose = owner === 'thumbnail' ? 'This thumbnail’s' : 'This clip’s';
  return [
    { value: 'accent', label: 'Theme accent', tip: `${whose} accent colour` },
    { value: 'text', label: 'Theme text', tip: `${whose} text colour` },
    { value: 'muted', label: 'Theme muted', tip: `${whose} muted colour` },
    { value: 'surface', label: 'Theme surface', tip: `${whose} surface colour` },
    { value: 'custom', label: 'Custom', tip: 'A colour of your own' },
  ] as const;
}

/** The colours the clip's theme roles stand for, as the swatch of a colour option shows them. */
export interface RoleColours {
  readonly accent: string;
  readonly text: string;
  readonly muted: string;
  readonly surface: string;
}

/** What a colour option shows for a role when the form is not given the theme's colours. */
const NO_ROLE_COLOURS: RoleColours = {
  accent: '#7cc4ff',
  text: '#f3f5f9',
  muted: '#a9b1c2',
  surface: '#14171f',
};

const FONT_LABELS: Readonly<Record<string, string>> = {
  display: 'Theme display',
  body: 'Theme body',
  numbers: 'Theme numbers',
  inter: 'Inter',
  outfit: 'Outfit',
  'saira-semi-condensed': 'Saira Semi Condensed',
  nunito: 'Nunito',
  newsreader: 'Newsreader',
};

/** How the form chooses files of the library (`asset` options). */
export interface FileChooser {
  /**
   * Shows the open dialog for a file of `types` and adds it to the library: its hash, or null
   * when the dialog was cancelled or the file refused (the user was told why).
   */
  pick(types: readonly AssetType[]): Promise<string | null>;
  /** The name shown for the file `sha256`. */
  name(sha256: string): string;
  /** A thumbnail of the file `sha256` (a picture, or a video's first frame). */
  thumbnail(sha256: string): HTMLElement;
}

/**
 * An option of up to this many choices is a segmented control, when its labels are short
 * enough (`SEGMENTED_CHARACTERS` in all) to fit the inspector's column side by side.
 */
const SEGMENTED_MAX = 3;
const SEGMENTED_CHARACTERS = 24;

/** Whether a choice of `labels` is shown as a segmented control (see {@link SEGMENTED_MAX}). */
export function isSegmented(labels: readonly string[]): boolean {
  return (
    labels.length <= SEGMENTED_MAX &&
    labels.reduce((total, label) => total + label.length, 0) <= SEGMENTED_CHARACTERS
  );
}
/** Texts longer than this are written in a text area. */
const SHORT_TEXT = 200;

/** The picker of a file of the library (see the module's notes). */
function fileControl(
  spec: Extract<OptionSpec, { kind: 'asset' }>,
  value: string,
  files: FileChooser | null,
  onChange: (value: OptionValue) => void,
): HTMLElement {
  const thumb = el('div', { class: 'studio-file__thumb', attrs: { 'aria-hidden': 'true' } });
  if (value !== '' && files !== null) thumb.append(files.thumbnail(value));
  const name = el('span', {
    class: 'studio-file__name',
    text: value === '' ? 'None' : (files?.name(value) ?? value.slice(0, 12)),
    attrs: { 'data-field': `option-${spec.key}-name` },
  });
  const choose = el('button', {
    class: 'btn btn--sm',
    text: 'Choose…',
    attrs: { type: 'button', 'data-asset-pick': spec.key, ...(files ? {} : { disabled: '' }) },
  });
  choose.addEventListener('click', () => {
    if (files === null) return;
    choose.disabled = true;
    // `pick` tells the user of its own failures and never rejects.
    void files
      .pick(spec.types)
      .then((picked) => {
        if (picked !== null && picked !== value) onChange(picked);
      })
      .finally(() => {
        choose.disabled = false;
      });
  });
  const remove = el('button', {
    class: 'btn btn--sm btn--ghost',
    text: 'Remove',
    attrs: {
      type: 'button',
      'data-asset-remove': spec.key,
      ...(value === '' ? { disabled: '' } : {}),
    },
  });
  remove.addEventListener('click', () => onChange(''));
  return el('div', { class: 'studio-file' }, [
    thumb,
    el('div', { class: 'studio-file__body' }, [
      name,
      el('div', { class: 'studio-file__actions' }, [choose, remove]),
    ]),
  ]);
}

/** The control of one option. */
function control(
  spec: OptionSpec,
  value: OptionValue,
  files: FileChooser | null,
  roles: RoleColours,
  owner: ThemeOwner,
  onChange: (value: OptionValue) => void,
  /** The value differs between the things shown: a choice has none selected. */
  blank = false,
): HTMLElement {
  const name = `option-${spec.key}`;
  switch (spec.kind) {
    case 'number':
      return rangeControl({
        label: spec.label,
        name,
        value: value as number,
        min: spec.min,
        max: spec.max,
        step: spec.step,
        ...(spec.unit === undefined ? {} : { unit: spec.unit }),
        commit: onChange,
      });
    case 'colour': {
      const custom = typeof value === 'string' && value.startsWith('#');
      const shown = custom
        ? (value as string)
        : (roles[value as keyof RoleColours] ?? roles.accent);
      // The swatch is the picker: the colour input lies over it, unseen.
      const picker = el('input', {
        attrs: { type: 'color', value: shown, 'aria-label': `${spec.label} colour` },
      });
      const swatch = el('span', { class: 'studio-swatch' }, [picker]);
      swatch.style.background = shown;
      picker.addEventListener('input', () => {
        swatch.style.background = picker.value;
      });
      picker.addEventListener('change', () => onChange(picker.value));
      const select = new Select<string>({
        label: spec.label,
        name,
        small: true,
        options: colourRoles(owner),
        value: blank ? null : custom ? 'custom' : (value as string),
        onChange(role) {
          // A role keeps the colour that was on show until the form is drawn again; a custom
          // colour starts as that colour too.
          if (role === 'custom') onChange(picker.value);
          else onChange(role);
        },
      });
      return el('div', { class: 'studio-colour-pair' }, [swatch, select.element]);
    }
    case 'enum':
      // A few short choices are all in view at once; more, or longer ones, are in a menu.
      if (isSegmented(spec.choices.map((choice) => choice.label))) {
        return new Segmented<string>({
          label: spec.label,
          name,
          options: spec.choices,
          value: blank ? null : (value as string),
          onChange,
        }).element;
      }
      return new Select<string>({
        label: spec.label,
        name,
        small: true,
        options: spec.choices,
        value: blank ? null : (value as string),
        onChange,
      }).element;
    case 'boolean':
      return createSwitch({
        label: spec.label,
        name,
        stateText: { on: 'On', off: 'Off' },
        checked: value === true,
        onChange,
      });
    case 'text':
    case 'template': {
      if (spec.maxLength > SHORT_TEXT) {
        const area = el('textarea', {
          class: 'studio-textarea',
          attrs: {
            rows: '3',
            maxlength: String(spec.maxLength),
            'aria-label': spec.label,
            'data-field': name,
          },
        });
        // As its default too: what it was drawn with (see the inspector's `keepTyping`).
        area.defaultValue = String(value);
        whenDone(area, () => onChange(area.value));
        // Typing stays in the text: the studio's keys are not shortcuts there.
        area.addEventListener('keydown', (event) => event.stopPropagation());
        return el('label', { class: 'input input--sm studio-area' }, [area]);
      }
      const input = el('input', {
        attrs: {
          type: 'text',
          value: String(value),
          maxlength: String(spec.maxLength),
          'aria-label': spec.label,
          'data-field': name,
        },
      });
      const done = whenDone(input, () => onChange(input.value));
      input.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        // Committed, and the field is left: the studio's keys (undo…) act again.
        done();
        input.blur();
      });
      return el('label', { class: 'input input--sm' }, [input]);
    }
    case 'font':
      return new Select<string>({
        label: spec.label,
        name,
        small: true,
        options: [...FONT_ROLES, ...FONT_IDS].map((font) => ({
          value: font,
          label: FONT_LABELS[font] ?? font,
        })),
        value: blank ? null : (value as string),
        onChange,
      }).element;
    case 'packFont':
      return new Select<string>({
        label: spec.label,
        name,
        small: true,
        options: [...FONT_ROLES, ...FONT_IDS, ...spec.packFonts].map((font) => ({
          value: font,
          label: FONT_LABELS[font] ?? font,
        })),
        value: blank ? null : (value as string),
        onChange,
      }).element;
    case 'image':
      return new Select<string>({
        label: spec.label,
        name,
        small: true,
        options: spec.choices.map((id) => ({ value: id, label: id })),
        value: blank ? null : String(value),
        onChange,
      }).element;
    case 'asset':
      return fileControl(spec, String(value), files, onChange);
  }
}

const NO_MIXED: ReadonlySet<string> = new Set();

/** The text of a colour written as `#rgb` or `#rrggbb` in any case, as `#rrggbb` in lower case; null for any other text. */
function hexColourOf(text: string): string | null {
  const found = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text.trim());
  if (found === null) return null;
  const digits = found[1]!.toLowerCase();
  const full = digits.length === 3 ? [...digits].map((digit) => digit + digit).join('') : digits;
  return `#${full}`;
}

/**
 * The row of the accent colour of a clip's own theme: a swatch (the colour picker) and the colour
 * as text. `accent` is null when the clips shown differ: the field is empty and says `Mixed`, and
 * setting a colour sets it for all of them. `onChange` gets a colour `#rrggbb` in lower case.
 */
export function accentRow(config: {
  accent: string | null;
  onChange: (accent: string) => void;
}): HTMLElement {
  const { accent, onChange } = config;
  const picker = el('input', {
    attrs: { type: 'color', value: accent ?? '#808080', 'aria-label': 'Theme accent colour' },
  });
  const swatch = el('span', { class: 'studio-swatch' }, [picker]);
  if (accent === null) swatch.classList.add('studio-swatch--mixed');
  else swatch.style.background = accent;
  const field = el('input', {
    attrs: {
      type: 'text',
      value: accent ?? '',
      maxlength: '7',
      placeholder: accent === null ? 'Mixed' : '',
      'aria-label': 'Theme accent colour as text',
      'data-field': 'theme-accent',
    },
  });
  const set = (colour: string): void => {
    swatch.classList.remove('studio-swatch--mixed');
    swatch.style.background = colour;
    picker.value = colour;
    field.value = colour;
    onChange(colour);
  };
  picker.addEventListener('input', () => {
    swatch.classList.remove('studio-swatch--mixed');
    swatch.style.background = picker.value;
  });
  picker.addEventListener('change', () => set(picker.value));
  const done = whenDone(field, () => {
    const colour = hexColourOf(field.value);
    // Text that is no colour goes back to the colour on show.
    if (colour === null) field.value = accent ?? '';
    else set(colour);
  });
  field.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key !== 'Enter') return;
    done();
    field.blur();
  });
  const row = formRow(
    'Theme accent',
    el('div', { class: 'studio-colour-pair' }, [
      swatch,
      el('label', { class: 'input input--sm' }, [field]),
    ]),
    'theme:accent',
  );
  row.dataset.tip =
    accent === null
      ? 'The selected clips differ: setting a colour sets it for all of them'
      : 'The accent colour of this clip’s theme';
  if (accent === null) row.dataset.mixed = 'true';
  return row;
}

/**
 * Empties the parts of a control that shows no one value that the control itself does not
 * (choices are built with none selected): text and numbers are cleared, a switch is neither on nor
 * off and a file shows none.
 */
function blankControl(control: HTMLElement): void {
  for (const input of control.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    'input:not([type=color]):not([type=range]), textarea',
  )) {
    input.value = '';
    input.placeholder = '—';
  }
  for (const node of control.querySelectorAll<HTMLElement>('[role=switch]')) {
    node.setAttribute('aria-checked', 'mixed');
    const text = node.nextElementSibling;
    if (text !== null) text.textContent = '—';
  }
  for (const node of control.querySelectorAll<HTMLElement>('.studio-file__name')) {
    node.textContent = '—';
  }
}

/**
 * Whether the row of `spec` is available: its `enabledIf` is not false given every option of
 * `schema` (an option `values` lacks counts at its default).
 */
export function rowEnabled(
  spec: OptionSpec,
  schema: readonly OptionSpec[],
  values: OptionValues,
): boolean {
  if (spec.enabledIf === undefined) return true;
  const complete = {
    ...Object.fromEntries(schema.map((entry) => [entry.key, entry.default])),
    ...values,
  };
  return isEnabled(spec.enabledIf, complete);
}

/**
 * The rows of the options of `schema` with `values`; `onChange` gets each change. Files are
 * chosen with `files` (none can be without it).
 */
export function optionRows(
  schema: readonly OptionSpec[],
  values: OptionValues,
  onChange: (key: string, value: OptionValue) => void,
  files: FileChooser | null = null,
  /** Every option of the style, when `schema` is one section of them (`enabledIf` reads the others). */
  all: readonly OptionSpec[] = schema,
  /** What the theme's roles stand for, for the swatch of a colour option. */
  roles: RoleColours = NO_ROLE_COLOURS,
  /** Options that have no one value (several clips differ): the field is blank until one is set. */
  mixed: ReadonlySet<string> = NO_MIXED,
  /** Whose theme the roles are: the tooltips of a colour option name it. */
  owner: ThemeOwner = 'clip',
): HTMLElement[] {
  return schema.map((spec) => {
    const differs = mixed.has(spec.key);
    // A text starts empty, so that leaving the blank field commits nothing.
    const shown =
      differs && (spec.kind === 'text' || spec.kind === 'template')
        ? ''
        : (values[spec.key] ?? spec.default);
    const built = control(
      spec,
      shown,
      files,
      roles,
      owner,
      (value) => onChange(spec.key, value),
      differs,
    );
    if (differs) blankControl(built);
    const row = formRow(spec.label, built, `option:${spec.key}`);
    if (differs) {
      row.dataset.mixed = 'true';
      row.dataset.tip = 'The selected clips differ: setting a value sets it for all of them';
    }
    if (spec.help !== undefined) {
      const label = row.querySelector<HTMLElement>('.studio-row__label');
      if (label !== null) {
        label.dataset.tip = spec.help;
        label.classList.add('studio-row__label--help');
      }
    }
    // A row the other options turn off stays in place but cannot be used.
    if (!rowEnabled(spec, all, values)) {
      row.classList.add('studio-row--off');
      row.inert = true;
    }
    return row;
  });
}
