/**
 * The controls of the thumbnail editor's properties, in the studio inspector's look: a section
 * (with a switch that turns it on), a labelled row, a slider with its number, a colour (with
 * "Use accent", which makes it follow the thumbnail's accent), a segmented choice and a switch. A
 * slider shows its value live and becomes one step of the history when it is let go.
 */

import type { ThumbnailColour } from '@ord/core';
import { el } from '../dom.ts';
import { numberField, rangeControl } from '../ui/options-form.ts';
import { Segmented } from '../ui/segmented.ts';
import { createSwitch } from '../ui/switch.ts';

/** How a control tells its changes: live (a slider being dragged), then kept. */
export interface ControlEvents<T> {
  /** The value while it is being chosen (shown, not kept). */
  live?(value: T): void;
  /** Takes back what `live` showed. */
  cancel?(): void;
  /** The value chosen: one step of the history. */
  commit(value: T): void;
}

/** A section of the panel: a title (with a switch that turns it on), and its rows when on. */
export function section(
  title: string,
  rows: readonly HTMLElement[],
  toggle?: { readonly on: boolean; readonly name: string; change(on: boolean): void },
): HTMLElement {
  const head = el('div', { class: 'thumb-sec__head' }, [el('span', { text: title })]);
  if (toggle !== undefined) {
    head.append(
      createSwitch({
        label: title,
        name: toggle.name,
        checked: toggle.on,
        onChange: toggle.change,
      }),
    );
  }
  return el('div', { class: 'thumb-sec' }, [head, ...(toggle?.on === false ? [] : rows)]);
}

/** A slider from `min` to `max` with its number (`unit` after it; `percent` shows 0–1 as %). */
export function slider(
  config: {
    readonly name: string;
    readonly value: number;
    readonly min: number;
    readonly max: number;
    readonly step: number;
    readonly unit?: string;
    readonly percent?: boolean;
  } & ControlEvents<number>,
): HTMLElement {
  const percent = config.percent === true;
  const unit = percent ? '%' : config.unit;
  return rangeControl({
    label: config.name,
    name: config.name,
    value: config.value,
    min: config.min,
    max: config.max,
    step: config.step,
    scale: percent ? 100 : 1,
    ...(unit === undefined ? {} : { unit }),
    attrs: { 'data-thumb-slider': config.name },
    ...(config.live === undefined ? {} : { live: config.live }),
    ...(config.cancel === undefined ? {} : { cancel: config.cancel }),
    commit: config.commit,
  });
}

/** A colour: a picker, and "Use accent" when the colour may follow the accent. */
export function colour(config: {
  readonly name: string;
  readonly value: ThumbnailColour;
  /** The accent now, which the picker shows while the colour follows it. */
  readonly accent: string;
  readonly allowAccent?: boolean;
  commit(value: ThumbnailColour): void;
}): HTMLElement {
  const follows = config.value === 'accent';
  const picker = el('input', {
    class: 'studio-colour',
    attrs: {
      type: 'color',
      value: follows ? config.accent : config.value,
      'aria-label': config.name,
      'data-thumb-colour': config.name,
    },
  });
  picker.addEventListener('change', () => config.commit(picker.value as ThumbnailColour));
  if (config.allowAccent === false) return el('div', { class: 'studio-pair' }, [picker]);
  const link = el('button', {
    class: 'btn btn--sm btn--ghost thumb-accent-link',
    text: follows ? 'Accent ✓' : 'Use accent',
    attrs: {
      type: 'button',
      'aria-pressed': String(follows),
      'data-tip': 'Follow the accent colour of the video',
      'data-thumb-accent': config.name,
      'data-focus-key': `accent:${config.name}`,
    },
  });
  link.addEventListener('click', () =>
    config.commit(follows ? (config.accent as ThumbnailColour) : 'accent'),
  );
  return el('div', { class: 'studio-pair' }, [picker, link]);
}

/** One of a few options, set at once. */
export function choice<T extends string>(config: {
  readonly name: string;
  readonly value: T;
  readonly options: readonly (readonly [T, string])[];
  commit(value: T): void;
}): HTMLElement {
  return new Segmented<T>({
    label: config.name,
    name: config.name,
    value: config.value,
    options: config.options.map(([value, label]) => ({ value, label })),
    onChange: (value) => config.commit(value),
  }).element;
}

/** A switch beside its text. */
export function toggle(config: {
  readonly label: string;
  readonly name: string;
  readonly on: boolean;
  commit(on: boolean): void;
}): HTMLElement {
  return createSwitch({
    label: config.label,
    name: config.name,
    checked: config.on,
    onChange: (on) => config.commit(on),
  });
}

/** A number field (a box's place and size), kept when the user leaves it or presses Enter. */
export function number(config: {
  readonly name: string;
  readonly prefix: string;
  readonly value: number;
  readonly disabled?: boolean;
  commit(value: number): void;
}): HTMLElement {
  const field = numberField({
    name: config.name,
    prefix: config.prefix,
    value: Math.round(config.value),
    onCommit: (value) => config.commit(Math.round(value)),
  });
  if (config.disabled === true) field.querySelector('input')!.disabled = true;
  return field;
}

/** A line of help under a control. */
export function hint(text: string | (Node | string)[]): HTMLElement {
  return typeof text === 'string'
    ? el('p', { class: 'thumb-hint', text })
    : el('p', { class: 'thumb-hint' }, text);
}
