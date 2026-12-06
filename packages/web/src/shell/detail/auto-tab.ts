/**
 * The detail panel's Auto tab: the mods Auto plays the selected difficulty with (EZ, HT, NF,
 * HR, HD, DT, NC, FL; conflicting ones replace each other), the speed of DT, NC or HT, what the
 * settings become under them (higher in one colour, lower in another), and the cursor style.
 * The natural cursor's own options are set in the player.
 */

import type { Beatmap } from '@ord/core';
import { el } from '../../dom.ts';
import type { IndexedDifficulty } from '../../library/library-index.ts';
import { AUTO_MOD_ACRONYMS } from '../../library/auto-mods.ts';
import type { AutoSettings } from '../../prefs/prefs.ts';
import { autoSpeed, moddedSettings, toggleAutoMod, withAutoSpeed } from './difficulty-stats.ts';
import { UNKNOWN } from '../lists/library-parts.ts';
import { formatLength } from '../screen/library-model.ts';

export interface AutoTabOptions {
  readonly difficulty: IndexedDifficulty;
  readonly auto: AutoSettings;
  /** The difficulty's parsed file; null while it is read (the settings show without mods). */
  readonly beatmap: Beatmap | null;
  /** The cursor style menu. */
  readonly cursor: HTMLElement;
  onChange(auto: AutoSettings): void;
}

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

export function renderAutoTab(options: AutoTabOptions): HTMLElement {
  const { difficulty, auto } = options;
  const mods = auto.mods;
  const modButtons = AUTO_MOD_ACRONYMS.map((acronym) => {
    const on = mods.some((mod) => mod.acronym === acronym);
    const button = el('button', {
      class: `auto-mod mod--${acronym}`,
      text: acronym,
      attrs: { type: 'button', 'aria-pressed': String(on), 'data-auto-mod': acronym },
    });
    button.addEventListener('click', () =>
      options.onChange({ ...auto, mods: toggleAutoMod(mods, acronym) }),
    );
    return button;
  });

  const speed = autoSpeed(mods);
  let speedRow: HTMLElement | null = null;
  if (speed !== null) {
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
    slider.addEventListener('input', () => {
      output.textContent = `${Number(slider.value).toFixed(2)}×`;
    });
    slider.addEventListener('change', () =>
      options.onChange({ ...auto, mods: withAutoSpeed(mods, Number(slider.value)) }),
    );
    speedRow = el('label', { class: 'auto-speed' }, [
      el('span', { text: `${speed.acronym} speed` }),
      slider,
      output,
      el('span', { class: 'faint', text: `${speed.min.toFixed(2)}× – ${speed.max.toFixed(2)}×` }),
    ]);
  }

  const info = difficulty.info;
  let values: HTMLElement[];
  if (options.beatmap === null) {
    values = [el('span', { class: 'faint', text: 'Reading the difficulty…' })];
  } else {
    const after = moddedSettings(options.beatmap, mods, {
      bpm: difficulty.bpm,
      lengthMs: info.lengthMs,
    });
    values = [
      compare('CS', decimal(info.cs), decimal(after.cs), after.cs - info.cs),
      compare('AR', decimal(info.ar), decimal(after.ar), after.ar - info.ar),
      compare('OD', decimal(info.od), decimal(after.od), after.od - info.od),
      compare('HP', decimal(info.hp), decimal(after.hp), after.hp - info.hp),
      compare(
        'BPM',
        difficulty.bpm === null ? UNKNOWN : String(Math.round(difficulty.bpm)),
        after.bpm === null ? UNKNOWN : String(Math.round(after.bpm)),
        difficulty.bpm === null || after.bpm === null ? 0 : after.bpm - difficulty.bpm,
      ),
      compare(
        'Length',
        formatLength(info.lengthMs),
        formatLength(after.lengthMs),
        after.lengthMs - info.lengthMs,
      ),
    ];
  }

  return el('div', { class: 'auto-tab', attrs: { 'data-field': 'auto-tab' } }, [
    el(
      'div',
      { class: 'auto-tab__mods', attrs: { role: 'group', 'aria-label': 'Auto mods' } },
      modButtons,
    ),
    speedRow,
    el('div', { class: 'auto-tab__values' }, values),
    el(
      'div',
      {
        class: 'auto-tab__cursor',
        attrs: {
          'data-tip':
            'Natural moves like a player, lazer like osu!lazer’s Auto, Dancer in curves. The natural cursor’s options are on the playback screen.',
        },
      },
      [options.cursor],
    ),
  ]);
}
