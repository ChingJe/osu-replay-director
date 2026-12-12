/**
 * The detail panel's Auto tab: the mods Auto plays the selected difficulty with (EZ, HT, NF,
 * HR, HD, DT, NC, FL; conflicting ones replace each other), the speed of DT, NC or HT, what the
 * settings become under them (higher in one colour, lower in another), and the cursor style.
 * The natural cursor's own options are set in the player.
 */

import type { Beatmap } from '@ord/core';
import { el } from '../../dom.ts';
import type { IndexedDifficulty } from '../../library/library-index.ts';
import type { AutoSettings } from '../../prefs/prefs.ts';
import { createAutoModsPicker } from '../../ui/auto-mods-picker.ts';

export interface AutoTabOptions {
  readonly difficulty: IndexedDifficulty;
  readonly auto: AutoSettings;
  /** The difficulty's parsed file; null while it is read (the settings show without mods). */
  readonly beatmap: Beatmap | null;
  /** The cursor style menu. */
  readonly cursor: HTMLElement;
  onChange(auto: AutoSettings): void;
}

export function renderAutoTab(options: AutoTabOptions): HTMLElement {
  const { difficulty, auto } = options;
  const { info } = difficulty;
  const picker = createAutoModsPicker({
    mods: auto.mods,
    base: {
      cs: info.cs,
      ar: info.ar,
      od: info.od,
      hp: info.hp,
      bpm: difficulty.bpm,
      lengthMs: info.lengthMs,
    },
    beatmap: options.beatmap,
    onChange: (mods) => options.onChange({ ...auto, mods }),
  });

  return el('div', { class: 'auto-tab', attrs: { 'data-field': 'auto-tab' } }, [
    picker.element,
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
