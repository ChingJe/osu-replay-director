/**
 * The inspector's form of a style's options, made from the style's option schema (core's
 * `OptionSpec`): a number is a slider with a field, a colour a theme role or a colour of its own,
 * a choice a select, a switch a switch, a text or a template a text field, a font a select of the
 * theme's roles and the shipped fonts. A file of the library (`asset`) cannot be chosen yet.
 * A new style needs no code here.
 */

import { FONT_IDS, FONT_ROLES } from '@ord/core';
import type { OptionSpec, OptionValue, OptionValues } from '@ord/core';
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
  const commit = (): void => {
    const value = input.valueAsNumber;
    if (Number.isFinite(value)) config.onCommit(value);
  };
  input.addEventListener('change', commit);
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

/** The control of one option. */
function control(
  spec: OptionSpec,
  value: OptionValue,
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
      const input = el('input', {
        attrs: {
          type: 'text',
          value: String(value),
          maxlength: String(spec.maxLength),
          'aria-label': spec.label,
          'data-field': name,
        },
      });
      input.addEventListener('change', () => onChange(input.value));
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
    case 'asset': {
      const button = el('button', {
        class: 'btn btn--sm',
        text: 'Choose a file…',
        attrs: { type: 'button', disabled: '', 'data-tip': 'Files come with custom elements' },
      });
      return button;
    }
  }
}

/** The rows of the options of `schema` with `values`; `onChange` gets each change. */
export function optionRows(
  schema: readonly OptionSpec[],
  values: OptionValues,
  onChange: (key: string, value: OptionValue) => void,
): HTMLElement[] {
  return schema.map((spec) =>
    formRow(
      spec.label,
      control(spec, values[spec.key] ?? spec.default, (value) => onChange(spec.key, value)),
    ),
  );
}
