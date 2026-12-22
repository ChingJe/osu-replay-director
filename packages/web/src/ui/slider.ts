/** The slider component: a range input with its value beside it. */

import { el } from '../dom.ts';
import { onSlider } from './slider-press.ts';

export interface SliderConfig {
  readonly name: string;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly value: number;
  /** The slider cannot be moved (its row says why). */
  readonly disabled?: boolean;
  /** Text shown in place of the value until the slider is moved (several things differ: `Mixed`). */
  readonly blank?: string;
  format(value: number): string;
  /** Every move of the slider, and the value from before a drag that is taken back. */
  onInput(value: number): void;
  /** The slider was let go (the browser's `change`): a drag is over. */
  onCommit?(value: number): void;
  /**
   * Called once with the function that shows a value set elsewhere on the slider (without
   * calling `onInput`), for a setting that also changes from outside the settings.
   */
  follow?(show: (value: number) => void): void;
}

/** A range slider with its value beside it (`data-setting-slider` for tests). */
export function slider(config: SliderConfig): HTMLElement {
  const input = el('input', {
    class: 'slider',
    attrs: {
      type: 'range',
      min: String(config.min),
      max: String(config.max),
      step: String(config.step),
      'aria-label': config.label,
      'data-setting-slider': config.name,
    },
  });
  const output = el('output', { class: 'setting-slider__value num' });
  let current = config.value;
  const show = (value: number): void => {
    current = value;
    input.value = String(value);
    output.textContent = config.format(value);
    input.setAttribute('aria-valuetext', config.format(value));
    const share = ((value - config.min) / (config.max - config.min)) * 100;
    input.style.setProperty('--fill', `${share}%`);
  };
  const showBlank = (): void => {
    if (config.blank === undefined) return;
    output.textContent = config.blank;
    input.removeAttribute('aria-valuetext');
  };
  const move = (value: number): void => {
    show(value);
    config.onInput(value);
  };
  const takeBack = (was: number): void => {
    move(was);
    if (was === config.value) showBlank();
  };
  onSlider(input, {
    at: () => current,
    move,
    commit: (value) => config.onCommit?.(value),
    takeBack,
    drop: takeBack,
  });
  input.disabled = config.disabled === true;
  show(config.value);
  showBlank();
  config.follow?.(show);
  return el('div', { class: 'setting-slider' }, [input, output]);
}
