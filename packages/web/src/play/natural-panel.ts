/**
 * The natural cursor's options panel: the cursor feel (shown as changed,
 * with a reset, once any option differs from it), the key style and the
 * seed, the main options and the advanced ones (folded away). Each slider
 * shows where players are (the band from the 10th to the 90th percentile
 * and a tick at the median) and where the default is. The DOM only: the
 * owner regenerates the play on `onChange` (see `auto-options.ts`).
 */

import {
  AUTO_KEY_STYLES,
  NATURAL_PRESETS,
  normalizeAutoCursor,
  sameNaturalTuning,
} from '@ord/core';
import type { AutoKeyStyle, NaturalPresetId, NormalizedAutoCursor } from '@ord/core';
import { el } from '../dom.ts';
import { DEFAULT_AUTO_SETTINGS } from '../prefs/prefs.ts';
import type { AutoSettings, NaturalPart } from '../prefs/prefs.ts';
import { icon } from '../ui/icons.ts';
import { onSlider } from '../ui/slider-press.ts';
import { Segmented } from '../ui/segmented.ts';
import { controlUsesKey } from '../keys/control-keys.ts';
import { Select } from '../ui/select.ts';
import {
  ADVANCED_GROUPS,
  MAIN_OPTIONS,
  NATURAL_PRESET_INFO,
  presetListName,
  presetName,
} from './natural-options.ts';
import type { NaturalOption } from './natural-options.ts';

/** What the panel changes of Auto's cursor (not its style, which the cursor menu sets). */
type NaturalCursorPatch = Partial<Pick<NormalizedAutoCursor, 'keys' | 'seed' | 'tuning'>>;

export interface NaturalPanelConfig {
  readonly settings: AutoSettings;
  /**
   * The panel's part changed. Only that part is handed back: the style may have changed
   * elsewhere since the panel was made, and the panel must not bring an old one back.
   */
  onChange(part: NaturalPart): void;
  /** What a slider shows while it moves, before `onChange`; null: its drag was taken back. */
  onDrag(part: NaturalPart | null): void;
  onClose(): void;
}

const KEY_LABELS: Record<AutoKeyStyle, string> = {
  hybrid: 'Hybrid',
  single: 'Single tap',
  alternate: 'Alternate',
};

/** The panel's element id (for the button that opens it). */
export const NATURAL_PANEL_ID = 'natural-panel';

/** Steps of every slider. */
const STEPS = 1000;

/** Largest seed a new one is drawn up to (any positive integer works). */
const NEW_SEED_MOST = 99_999;

interface SliderControl {
  readonly option: NaturalOption;
  readonly input: HTMLInputElement;
  readonly value: HTMLElement;
}

export class NaturalPanel {
  readonly element: HTMLElement;
  private settings: AutoSettings;
  private readonly config: NaturalPanelConfig;
  private readonly presetSelect: Select<NaturalPresetId>;
  private readonly presetReset: HTMLButtonElement;
  private readonly presetState: HTMLElement;
  private readonly keys: Segmented<AutoKeyStyle>;
  private readonly seedInput: HTMLInputElement;
  private readonly status: HTMLElement;
  private readonly sliders: SliderControl[] = [];

  constructor(config: NaturalPanelConfig) {
    this.config = config;
    this.settings = config.settings;

    this.presetSelect = new Select<NaturalPresetId>({
      label: 'Cursor feel',
      name: 'natural-preset',
      options: NATURAL_PRESET_INFO.map((info) => ({
        value: info.id,
        label: presetListName(info.id),
      })),
      value: this.settings.naturalPreset,
      onChange: (preset) => this.change({ tuning: NATURAL_PRESETS[preset] }, preset),
    });
    this.presetReset = el('button', {
      class: 'btn btn--sm',
      attrs: { type: 'button', 'data-natural': 'preset-reset' },
    });
    this.presetReset.addEventListener('click', () =>
      this.change({ tuning: NATURAL_PRESETS[this.settings.naturalPreset] }),
    );
    this.presetState = el('p', { class: 'natural-panel__state' });

    this.keys = new Segmented<AutoKeyStyle>({
      label: 'Key style',
      name: 'natural-keys',
      options: AUTO_KEY_STYLES.map((value) => ({ value, label: KEY_LABELS[value] })),
      value: this.settings.cursor.keys,
      onChange: (keys) => this.change({ keys }),
    });
    this.seedInput = el('input', {
      class: 'num',
      attrs: {
        id: 'natural-seed',
        type: 'number',
        min: '1',
        step: '1',
        inputmode: 'numeric',
        'data-natural': 'seed',
      },
    });
    this.seedInput.addEventListener('change', () => {
      // Rounded and clamped as Auto takes it; anything else is seed 1.
      const seed = normalizeAutoCursor({ seed: Number(this.seedInput.value) || 1 }).seed;
      this.seedInput.value = String(seed);
      this.change({ seed });
    });
    const newSeed = el('button', {
      class: 'btn btn--sm',
      text: 'New',
      attrs: { type: 'button', 'data-tip': 'Another virtual player', 'data-natural': 'new-seed' },
    });
    newSeed.addEventListener('click', () =>
      this.change({ seed: 1 + Math.floor(Math.random() * NEW_SEED_MOST) }),
    );

    const resetAll = el('button', {
      class: 'btn btn--sm btn--ghost',
      text: 'Reset all',
      attrs: { type: 'button', 'data-natural': 'reset-all' },
    });
    resetAll.addEventListener('click', () => {
      const { keys, seed, tuning } = DEFAULT_AUTO_SETTINGS.cursor;
      this.change({ keys, seed, tuning }, DEFAULT_AUTO_SETTINGS.naturalPreset);
    });
    const close = el(
      'button',
      {
        class: 'icon-btn icon-btn--sm',
        attrs: { type: 'button', 'aria-label': 'Close', 'data-tip': 'Close', 'data-kbd': 'Esc' },
      },
      [icon('x')],
    );
    close.addEventListener('click', () => config.onClose());
    this.status = el('p', { class: 'natural-panel__status', attrs: { 'aria-live': 'polite' } });

    const advanced = el('details', { class: 'disclosure', attrs: { 'data-natural': 'advanced' } }, [
      el('summary', { text: 'Advanced' }),
      el(
        'div',
        { class: 'disclosure__body' },
        ADVANCED_GROUPS.map((group) =>
          el('div', { class: 'natural-panel__group' }, [
            el('h4', { class: 'section-label', text: group.name }),
            ...group.options.map((option) => this.slider(option)),
          ]),
        ),
      ),
    ]);

    this.element = el(
      'aside',
      {
        class: 'natural-panel',
        attrs: {
          id: NATURAL_PANEL_ID,
          'aria-label': 'Natural cursor options',
          'data-natural': 'panel',
          tabindex: '-1',
        },
      },
      [
        el('div', { class: 'natural-panel__head' }, [
          el('h2', { text: 'Natural cursor' }),
          resetAll,
          close,
        ]),
        el('div', { class: 'natural-panel__body' }, [
          el('section', {}, [
            el('h3', { class: 'section-label', text: 'Cursor feel' }),
            el('div', { class: 'natural-panel__row' }, [
              this.presetSelect.element,
              this.presetReset,
            ]),
            this.presetState,
            this.status,
          ]),
          el('section', {}, [
            el('h3', { class: 'section-label', text: 'Keys and seed' }),
            el('div', { class: 'natural-panel__row' }, [this.keys.element]),
            el('div', { class: 'natural-panel__row' }, [
              el('label', { class: 'natural-panel__grow', attrs: { for: 'natural-seed' } }, [
                'Seed ',
                el('span', { class: 'faint', text: '(one virtual player per seed)' }),
              ]),
              el('span', { class: 'input input--sm natural-panel__seed' }, [this.seedInput]),
              newSeed,
            ]),
          ]),
          el('section', {}, [
            el('h3', { class: 'section-label', text: 'Main options' }),
            legend(),
            ...MAIN_OPTIONS.map((option) => this.slider(option)),
          ]),
          advanced,
        ]),
      ],
    );
    // Esc closes the panel. A key the focused control uses itself stays in the
    // panel; any other (Space on a slider, say) goes on to the player's shortcuts.
    this.element.addEventListener('keydown', (event) => {
      const target = event.target as Element | null;
      if (target?.closest?.('.menu')) return;
      if (event.key === 'Escape') {
        event.stopPropagation();
        event.preventDefault();
        config.onClose();
      } else if (controlUsesKey(target, event.key)) {
        event.stopPropagation();
      }
    });
    this.render();
  }

  /** Moves the keyboard focus into the panel, to its first control (the preset). */
  focus(): void {
    this.presetSelect.element.querySelector<HTMLElement>('button')?.focus();
  }

  /** Shows `settings`, which something else set (the project's undo, a layout preset). */
  setSettings(settings: AutoSettings): void {
    this.settings = settings;
    for (const { option, input } of this.sliders) input.value = this.positionOf(option);
    this.render();
  }

  /** A line under the preset: what the generation is doing, or how long it took. */
  setStatus(text: string): void {
    this.status.textContent = text;
  }

  destroy(): void {
    this.presetSelect.destroy();
  }

  private change(
    cursor: NaturalCursorPatch,
    naturalPreset: NaturalPresetId = this.settings.naturalPreset,
    tell: (part: NaturalPart) => void = (part) => this.config.onChange(part),
  ): void {
    this.settings = {
      ...this.settings,
      cursor: { ...this.settings.cursor, ...cursor },
      naturalPreset,
    };
    this.render();
    const { keys, seed, tuning } = this.settings.cursor;
    tell({ keys, seed, tuning, naturalPreset });
  }

  private positionOf(option: NaturalOption): string {
    return String(Math.round(option.position(this.settings.cursor.tuning) * STEPS));
  }

  private slider(option: NaturalOption): HTMLElement {
    const id = `natural-${option.id}`;
    const input = el('input', {
      class: 'slider',
      attrs: { type: 'range', min: '0', max: String(STEPS), id, 'data-option': option.id },
    });
    const moved = (value: number): NaturalCursorPatch => ({
      tuning: option.withPosition(this.settings.cursor.tuning, value / STEPS),
    });
    const takeBack = (): void => this.config.onDrag(null);
    onSlider(input, {
      at: () => Number(this.positionOf(option)),
      move: (value, by) => {
        // The `change` of a key comes with it, and is what is kept.
        if (by === 'drag') this.change(moved(value), undefined, (part) => this.config.onDrag(part));
      },
      commit: (value) => this.change(moved(value)),
      takeBack,
      drop: takeBack,
    });
    const value = el('span', { class: 'natural-option__value num' });
    const marks = el('div', { class: 'natural-option__marks', attrs: { 'aria-hidden': 'true' } });
    const at = (position: number): string => `${(100 * position).toFixed(2)}%`;
    if (option.players) {
      const [lo, median, hi] = option.players;
      const band = el('div', { class: 'natural-option__band' });
      band.style.left = at(lo);
      band.style.width = at(Math.max(0.01, hi - lo));
      const tick = el('div', { class: 'natural-option__median' });
      tick.style.left = at(median);
      marks.append(band, tick);
    }
    const mark = el('div', { class: 'natural-option__default' });
    mark.style.left = at(option.defaultPosition);
    marks.append(mark);
    this.sliders.push({ option, input, value });
    return el('div', { class: 'natural-option' }, [
      el('div', { class: 'natural-option__head' }, [
        el('label', { attrs: { for: id }, text: option.label }),
        value,
      ]),
      el('div', { class: 'natural-option__track' }, [input, marks]),
      el('div', { class: 'natural-option__ends' }, [
        el('span', { text: option.ends[0] }),
        el('span', { text: option.ends[1] }),
      ]),
      ...(option.playersNote
        ? [el('p', { class: 'natural-option__players', text: option.playersNote })]
        : []),
      el('p', { class: 'natural-option__limit', text: option.limit }),
    ]);
  }

  private render(): void {
    const { naturalPreset: preset, cursor } = this.settings;
    const { tuning, keys, seed } = cursor;
    const custom = !sameNaturalTuning(tuning, NATURAL_PRESETS[preset]);
    const name = presetName(preset);
    // The preset's own entry reads "Custom" while its options are changed.
    this.presetSelect.setOptions(
      NATURAL_PRESET_INFO.map((info) => ({
        value: info.id,
        label: custom && info.id === preset ? 'Custom' : presetListName(info.id),
      })),
    );
    this.presetSelect.setValue(preset);
    this.presetReset.hidden = !custom;
    this.presetReset.textContent = `Reset to ${name}`;
    this.presetState.textContent = custom
      ? `Custom (changed from ${name})`
      : (NATURAL_PRESET_INFO.find((info) => info.id === preset)?.description ?? '');
    this.presetState.classList.toggle('is-custom', custom);
    this.keys.setValue(keys);
    if (document.activeElement !== this.seedInput) this.seedInput.value = String(seed);
    for (const { option, input, value } of this.sliders) {
      // Not while it is dragged: its own position is finer than the value's.
      if (document.activeElement !== input) input.value = this.positionOf(option);
      input.style.setProperty('--fill', `${(100 * Number(input.value)) / STEPS}%`);
      value.textContent = option.format(tuning);
      input.setAttribute('aria-valuetext', value.textContent);
    }
  }
}

/** What the marks under the sliders mean. */
function legend(): HTMLElement {
  return el('div', { class: 'natural-panel__legend' }, [
    el('span', {}, [el('i', { class: 'natural-option__band' }), 'players (10th–90th)']),
    el('span', {}, [el('i', { class: 'natural-option__median' }), "players' median"]),
    el('span', {}, [el('i', { class: 'natural-option__default' }), 'default']),
  ]);
}
