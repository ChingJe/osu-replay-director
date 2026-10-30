/**
 * The inspector's form of a style's options, made from the style's option schema (core's
 * `OptionSpec`): a number is a slider with a field, a colour a theme role or a colour of its own,
 * a choice a select, a switch a switch, a text or a template a text field, a font a select of the
 * theme's roles and the shipped fonts, a file of the library (`asset`) a picker: a thumbnail,
 * the file's name, "Choose…" (the main process's open dialog) and "Remove". A long text (the text
 * the user adds) is a text area. A new style needs no code here.
 */

import { FONT_IDS, FONT_ROLES } from '@ord/core';
import type { AssetType, OptionSpec, OptionValue, OptionValues } from '@ord/core';
import { el } from '../dom.ts';
import { Select } from '../ui/select.ts';
import { createSwitch } from '../ui/switch.ts';

/** A form row: a label and its control. */
export function formRow(label: string, control: HTMLElement): HTMLElement {
  return el('div', { class: 'studio-row' }, [
    el('span', { class: 'studio-row__label', text: label }),
    control,
  ]);
}

/**
 * Calls `commit` when the user is done with `field` (it lost the focus, the browser told of a
 * change, or the caller calls the function returned, on Enter) and its text is not the one last committed or drawn. The browser's change event alone
 * would miss text the inspector gave back to a field drawn again while it was typed in (it does
 * not report a value set by the page), and would leave it uncommitted.
 */
function whenDone(field: HTMLInputElement | HTMLTextAreaElement, commit: () => void): () => void {
  let last = field.value;
  const done = (): void => {
    // A field drawn over (its text given to the field that replaced it) commits nothing.
    if (!field.isConnected || field.value === last) return;
    last = field.value;
    commit();
  };
  field.addEventListener('change', done);
  field.addEventListener('blur', done);
  return done;
}

/** A number field; `onCommit` gets a finite number when the user leaves it or presses Enter. */
export function numberField(config: {
  readonly value: number;
  readonly name: string;
  readonly prefix?: string;
  readonly unit?: string;
  readonly step?: number;
  onCommit(value: number): void;
}): HTMLElement {
  const input = el('input', {
    attrs: {
      type: 'number',
      step: String(config.step ?? 1),
      value: String(Math.round(config.value * 100) / 100),
      'aria-label': config.name,
      'data-field': config.name,
    },
  });
  whenDone(input, () => {
    const value = input.valueAsNumber;
    if (Number.isFinite(value)) config.onCommit(value);
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') input.blur();
  });
  return el('label', { class: 'input input--sm studio-num' }, [
    config.prefix ? el('span', { class: 'studio-num__prefix', text: config.prefix }) : null,
    input,
    config.unit ? el('span', { class: 'studio-num__unit', text: config.unit }) : null,
  ]);
}

const COLOUR_ROLES = [
  { value: 'accent', label: 'Accent' },
  { value: 'text', label: 'Text' },
  { value: 'muted', label: 'Muted' },
  { value: 'custom', label: 'Custom' },
] as const;

const FONT_LABELS: Readonly<Record<string, string>> = {
  display: 'Theme display',
  body: 'Theme body',
  numbers: 'Theme numbers',
  inter: 'Inter',
  outfit: 'Outfit',
  'saira-semi-condensed': 'Saira Semi Condensed',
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
  onChange: (value: OptionValue) => void,
): HTMLElement {
  const name = `option-${spec.key}`;
  switch (spec.kind) {
    case 'number': {
      const slider = el('input', {
        class: 'slider',
        attrs: {
          type: 'range',
          min: String(spec.min),
          max: String(spec.max),
          step: String(spec.step),
          value: String(value),
          'aria-label': spec.label,
        },
      });
      const fill = (): void =>
        slider.style.setProperty(
          '--fill',
          `${((slider.valueAsNumber - spec.min) / (spec.max - spec.min)) * 100}%`,
        );
      fill();
      slider.addEventListener('input', fill);
      slider.addEventListener('change', () => onChange(slider.valueAsNumber));
      const field = numberField({
        value: value as number,
        name,
        step: spec.step,
        ...(spec.unit === undefined ? {} : { unit: spec.unit }),
        onCommit(next) {
          // Kept within the range, on a step.
          const steps = Math.round((next - spec.min) / spec.step);
          onChange(Math.min(spec.max, Math.max(spec.min, spec.min + steps * spec.step)));
        },
      });
      return el('div', { class: 'studio-slider' }, [slider, field]);
    }
    case 'colour': {
      const custom = typeof value === 'string' && value.startsWith('#');
      const picker = el('input', {
        class: 'studio-colour',
        attrs: {
          type: 'color',
          value: custom ? (value as string) : '#ffffff',
          'aria-label': `${spec.label} colour`,
        },
      });
      picker.hidden = !custom;
      picker.addEventListener('change', () => onChange(picker.value));
      const select = new Select<string>({
        label: spec.label,
        name,
        small: true,
        options: COLOUR_ROLES,
        value: custom ? 'custom' : (value as string),
        onChange(role) {
          if (role === 'custom') {
            picker.hidden = false;
            onChange(picker.value);
          } else {
            onChange(role);
          }
        },
      });
      return el('div', { class: 'studio-pair' }, [select.element, picker]);
    }
    case 'enum':
      return new Select<string>({
        label: spec.label,
        name,
        small: true,
        options: spec.choices,
        value: value as string,
        onChange,
      }).element;
    case 'boolean':
      return createSwitch({ label: spec.label, name, checked: value === true, onChange });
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
        if (event.key === 'Enter') done();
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
        value: value as string,
        onChange,
      }).element;
    case 'asset':
      return fileControl(spec, String(value), files, onChange);
  }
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
): HTMLElement[] {
  return schema.map((spec) =>
    formRow(
      spec.label,
      control(spec, values[spec.key] ?? spec.default, files, (value) => onChange(spec.key, value)),
    ),
  );
}
