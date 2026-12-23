/**
 * The picker of Auto's mods: the eight mod buttons (conflicting ones replace each other), the
 * speed of DT, NC or HT, and what the settings become under the mods (higher in one colour,
 * lower in another). The library's Auto tab and the studio's top bar show this one component, so
 * that both follow the same rules. It only reports the mods chosen: the owner decides what a
 * choice does.
 */

import { acronymsInWrittenOrder } from '@ord/core';
import type { AppliedMod, Beatmap } from '@ord/core';
import { el } from '../dom.ts';
import { AUTO_MOD_ACRONYMS } from '../library/auto-mods.ts';
import {
  autoSpeed,
  moddedSettings,
  toggleAutoMod,
  withAutoSpeed,
} from '../playback/auto-mods-edit.ts';
import { onSlider } from './slider-press.ts';
import { formatSeconds } from './time-format.ts';

/** What a difficulty plays with before any mods, as the picker compares it. */
export interface PickerBase {
  readonly cs: number;
  readonly ar: number;
  readonly od: number;
  readonly hp: number;
  /** The tempo the play is named by; null when the difficulty has none. */
  readonly bpm: number | null;
  readonly lengthMs: number;
}

export interface AutoModsPickerOptions {
  readonly mods: readonly AppliedMod[];
  readonly base: PickerBase;
  /** The difficulty's parsed file; null while it is read (the settings show without mods). */
  readonly beatmap: Beatmap | null;
  /** A mod was clicked or the speed was released: the mods now chosen. */
  onChange(mods: AppliedMod[]): void;
  /** The speed is being dragged: the mods it would make, before they are chosen. */
  onPreview?(mods: AppliedMod[]): void;
}

export interface AutoModsPicker {
  readonly element: HTMLElement;
}

/** The text of a value that is not known. */
const UNKNOWN = '—';

/** One setting before and after the mods: `9.3 → 10`, coloured by the direction. */
function compare(label: string, before: string, after: string, change: number): HTMLElement {
  const direction = Math.abs(change) < 1e-6 ? 'same' : change > 0 ? 'up' : 'down';
  return el(
    'div',
    { class: 'auto-value', attrs: { 'data-change': direction, 'data-setting': label } },
    [
      el('span', { class: 'auto-value__key', text: label }),
      el('span', { class: 'auto-value__before', text: before }),
      direction === 'same' ? null : el('span', { class: 'auto-value__after', text: `→ ${after}` }),
    ],
  );
}

const decimal = (value: number): string => String(Math.round(value * 100) / 100);

/** The six comparisons of the picker for `mods`. */
function values(options: AutoModsPickerOptions, mods: readonly AppliedMod[]): HTMLElement[] {
  const { base, beatmap } = options;
  if (beatmap === null) return [el('span', { class: 'faint', text: 'Reading the difficulty…' })];
  const after = moddedSettings(beatmap, mods, { bpm: base.bpm, lengthMs: base.lengthMs });
  return [
    compare('CS', decimal(base.cs), decimal(after.cs), after.cs - base.cs),
    compare('AR', decimal(base.ar), decimal(after.ar), after.ar - base.ar),
    compare('OD', decimal(base.od), decimal(after.od), after.od - base.od),
    compare('HP', decimal(base.hp), decimal(after.hp), after.hp - base.hp),
    compare(
      'BPM',
      base.bpm === null ? UNKNOWN : String(Math.round(base.bpm)),
      after.bpm === null ? UNKNOWN : String(Math.round(after.bpm)),
      base.bpm === null || after.bpm === null ? 0 : after.bpm - base.bpm,
    ),
    compare(
      'Length',
      formatSeconds(base.lengthMs),
      formatSeconds(after.lengthMs),
      after.lengthMs - base.lengthMs,
    ),
  ];
}

/** The speed row of `mods`' speed mod; null without one. */
function speedRow(
  options: AutoModsPickerOptions,
  mods: readonly AppliedMod[],
  showValues: (mods: readonly AppliedMod[]) => void,
): HTMLElement | null {
  const speed = autoSpeed(mods);
  if (speed === null) return null;
  const output = el('output', { text: `${speed.speed.toFixed(2)}×` });
  const slider = el('input', {
    attrs: {
      type: 'range',
      min: String(speed.min),
      max: String(speed.max),
      step: '0.01',
      value: String(speed.speed),
      'aria-label': `${speed.acronym} speed`,
      'data-field': 'auto-speed',
    },
  });
  const show = (value: number): void => {
    output.textContent = `${value.toFixed(2)}×`;
    const dragged = withAutoSpeed(mods, value);
    showValues(dragged);
    options.onPreview?.(dragged);
  };
  onSlider(slider, {
    move: show,
    commit: (value) => options.onChange(withAutoSpeed(mods, value)),
    takeBack: show,
    drop: show,
  });
  return el('label', { class: 'auto-speed' }, [
    el('span', { text: `${speed.acronym} speed` }),
    slider,
    output,
    el('span', { class: 'faint', text: `${speed.min.toFixed(2)}× – ${speed.max.toFixed(2)}×` }),
  ]);
}

/** The picker for `options.mods`; the owner makes a new one when the mods it shows change. */
export function createAutoModsPicker(options: AutoModsPickerOptions): AutoModsPicker {
  const { mods } = options;
  const buttons = acronymsInWrittenOrder(AUTO_MOD_ACRONYMS).map((acronym) => {
    const on = mods.some((mod) => mod.acronym === acronym);
    const button = el('button', {
      class: `auto-mod mod--${acronym}`,
      text: acronym,
      attrs: { type: 'button', 'aria-pressed': String(on), 'data-auto-mod': acronym },
    });
    button.addEventListener('click', () => options.onChange(toggleAutoMod(mods, acronym)));
    return button;
  });
  const shown = el('div', { class: 'auto-picker__values' }, values(options, mods));
  const showValues = (now: readonly AppliedMod[]): void =>
    shown.replaceChildren(...values(options, now));
  const element = el('div', { class: 'auto-picker' }, [
    el(
      'div',
      { class: 'auto-picker__mods', attrs: { role: 'group', 'aria-label': 'Mods' } },
      buttons,
    ),
    speedRow(options, mods, showValues),
    shown,
  ]);
  return { element };
}
