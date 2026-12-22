/**
 * The master strip of the mixer, fixed at its right: the fader and meter of the whole mix, and the
 * Loudness section (whether the final mix is normalised and to which level). While the mix is
 * normalised the target sets the level, so the fader is off and says so.
 */

import { TARGET_LUFS_LIMITS } from '@ord/core/edit';
import type { MasterBus } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { Select } from '../../ui/select.ts';
import { createSwitch } from '../../ui/switch.ts';
import { numberField } from '../../ui/options-form.ts';
import { keepingFocus } from '../../ui/keep-focus.ts';
import { holdWhilePressed } from '../../ui/press-hold.ts';
import type { PressHold } from '../../ui/press-hold.ts';
import type { StudioState } from '../../project/studio-state.ts';
import type { LoudnessReading } from '../preview/loudness-status.ts';
import { Fader } from './fader.ts';
import { Meter } from './meter.ts';
import { analyzeEnabled, formatDb, loudnessHint, loudnessText, spread } from './mixer-model.ts';
import { levelBox } from './mixer-strips.ts';
import { withTip } from '../panel/parts.ts';

/** What the master fader's tip says while the mix is normalized. */
const NORMALIZING_TIP = 'Normalization sets the final level, so the master volume is not applied.';

/**
 * A switch with a tip: on its row (the pointer over the label) and on the button itself, which is
 * what the keyboard focuses.
 */
function tipSwitch(row: HTMLElement, text: string): HTMLElement {
  const button = row.querySelector<HTMLElement>('button');
  if (button !== null) withTip(button, text);
  return withTip(row, text);
}

/** The targets the menu offers (-24 to -9 LUFS can be typed beside it). */
const TARGETS = [
  { value: '-14', label: '-14 LUFS · streaming' },
  { value: '-16', label: '-16 LUFS · podcasts' },
  { value: '-23', label: '-23 LUFS · broadcast' },
] as const;

/** What the Loudness section shows of the preview's measure, and how it asks for a new one. */
export interface LoudnessSource {
  reading(): LoudnessReading;
  /** Calls `listener` whenever the reading changes; returns the way to stop. */
  subscribe(listener: () => void): () => void;
  /** Measures the whole mix again ("Analyze now"). */
  analyze(): void;
}

export class MasterStrip {
  readonly element: HTMLElement;
  readonly meter: Meter;
  readonly fader: Fader;
  private readonly state: StudioState;
  private readonly box: ReturnType<typeof levelBox>;
  /** The column of the fader and the number: its tip says why the fader is off while normalizing. */
  private readonly column: HTMLElement;
  private readonly loudness: HTMLElement;
  private readonly source: LoudnessSource;
  /** Stops following the preview's measure; null before the strip is first drawn. */
  private unsubscribe: (() => void) | null = null;
  /** The line and button of the Loudness section that show the measure (made with the section). */
  private result: { text: HTMLElement; analyze: HTMLButtonElement } | null = null;
  /** The master the loudness section was drawn for. */
  private drawn = '';
  /** Holds the drawing of the Loudness section back while a control of it is pressed. */
  private readonly press: PressHold;

  constructor(state: StudioState, source: LoudnessSource) {
    this.state = state;
    this.source = source;
    const live = (db: number): void => {
      state.previewEdit({ op: 'setMaster', patch: { volumeDb: db } });
    };
    const end = (): void => state.finish('Master volume');
    this.fader = new Fader({
      name: 'master',
      label: 'Master volume',
      value: () => spread([this.master().volumeDb]),
      disabled: () => this.master().normalize,
      live,
      end,
      cancel: () => void state.cancel(),
      reset: () => {
        state.edit({ op: 'setMaster', patch: { volumeDb: 0 } });
      },
    });
    this.meter = new Meter('master', 'Level of the exported mix');
    this.box = levelBox('mixer-master', 'Master volume in dB', {
      value: () => this.master().volumeDb,
      live,
      end,
      cancel: () => void state.cancel(),
      set: (db) => {
        state.edit({ op: 'setMaster', patch: { volumeDb: db } });
      },
    });
    this.column = el('div', { class: 'mx-col', attrs: { 'data-mixer-note': 'master' } }, [
      el('div', { class: 'mx-fm' }, [this.fader.element, this.meter.element]),
      this.box.element,
    ]);
    this.loudness = el('div', { class: 'mx-loudness', attrs: { 'data-mixer': 'loudness' } });
    this.press = holdWhilePressed(this.loudness, () => this.update());
    this.element = el('div', { class: 'mx-master', attrs: { 'data-mixer-master': '' } }, [
      el('div', { class: 'mx-strip mx-strip--master' }, [
        el('div', { class: 'mx-strip__head' }, [
          el('div', { class: 'mx-strip__line' }, [
            el('span', { class: 'mx-strip__tn', text: 'M' }),
            el('span', { class: 'mx-strip__name', text: 'Master' }),
          ]),
          el('span', { class: 'mx-strip__sub', text: 'Export mix' }),
        ]),
        el('div', { class: 'mx-strip__body' }, [this.column]),
      ]),
      this.loudness,
    ]);
  }

  dispose(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  private master(): Readonly<MasterBus> {
    return this.state.timeline.master;
  }

  /** Draws the fader, the number and the Loudness section for the project now. */
  update(): void {
    // Followed from the first drawing on, not from the construction: the studio is still being put together then.
    this.unsubscribe ??= this.source.subscribe(() => this.showResult());
    const master = this.master();
    this.box.show(formatDb(master.volumeDb), master.normalize);
    // The fader takes the keyboard, the column the pointer over the number and the meter.
    for (const node of [this.column, this.fader.element]) {
      if (master.normalize) withTip(node, NORMALIZING_TIP);
      else delete node.dataset.tip;
    }
    this.element.toggleAttribute('data-normalized', master.normalize);
    this.fader.update();
    const key = JSON.stringify([master.normalize, master.targetLufs]);
    if (key !== this.drawn && !this.press.held()) {
      this.drawn = key;
      keepingFocus(this.loudness, () => this.drawLoudness(master));
    }
    this.showResult();
  }

  /** Shows the measure: "Measuring…" or "Measured -17.3 LUFS · +3.3 dB", and the button that measures again. */
  private showResult(): void {
    const { result } = this;
    if (result === null) return;
    const { normalize } = this.master();
    const reading = this.source.reading();
    // Off, the hint below says so: there is nothing to measure.
    result.text.hidden = !normalize;
    result.text.textContent = normalize ? loudnessText(reading) : '';
    result.text.dataset.state = reading.state;
    result.analyze.disabled = !analyzeEnabled(normalize, reading);
  }

  private drawLoudness(master: Readonly<MasterBus>): void {
    const { state } = this;
    const known = TARGETS.some((target) => Number(target.value) === master.targetLufs);
    const target = new Select<string>({
      label: 'Target loudness',
      name: 'master-target-preset',
      small: true,
      options: known
        ? TARGETS
        : [...TARGETS, { value: String(master.targetLufs), label: `${master.targetLufs} LUFS` }],
      value: String(master.targetLufs),
      onChange: (value) => state.edit({ op: 'setMaster', patch: { targetLufs: Number(value) } }),
    });
    target.disable(master.normalize ? null : 'Normalization is off');
    const custom = numberField({
      value: master.targetLufs,
      name: 'master-target',
      unit: 'LUFS',
      step: 1,
      onCommit: (value) =>
        state.edit({
          op: 'setMaster',
          patch: {
            targetLufs: Math.min(TARGET_LUFS_LIMITS.max, Math.max(TARGET_LUFS_LIMITS.min, value)),
          },
        }),
    });
    const text = el('p', {
      class: 'mx-loudness__result',
      attrs: { 'data-mixer': 'loudness-result', 'aria-live': 'polite' },
    });
    const analyze = el('button', {
      class: 'btn btn--sm',
      text: 'Analyze now',
      attrs: { type: 'button', 'data-mixer': 'analyze' },
    });
    analyze.addEventListener('click', () => this.source.analyze());
    this.result = { text, analyze };
    const hint = loudnessHint(master.normalize);
    const normalizeSwitch = createSwitch({
      label: 'Normalize loudness',
      name: 'master-normalize',
      checked: master.normalize,
      onChange: (normalize) => state.edit({ op: 'setMaster', patch: { normalize } }),
    });
    this.loudness.replaceChildren(
      el('div', { class: 'mx-loudness__title', text: 'Loudness' }),
      tipSwitch(normalizeSwitch, hint),
      el('div', { class: 'mx-loudness__row' }, [target.element, custom]),
      el('div', { class: 'mx-loudness__measure' }, [text, analyze]),
    );
  }
}
