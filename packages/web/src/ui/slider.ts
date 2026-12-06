/** The slider component: a range input with its value beside it. */

import { el } from '../dom.ts';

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
  /** Every move of the slider. */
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
  const show = (value: number): void => {
    input.value = String(value);
    output.textContent = config.format(value);
    input.setAttribute('aria-valuetext', config.format(value));
    const share = ((value - config.min) / (config.max - config.min)) * 100;
    input.style.setProperty('--fill', `${share}%`);
  };
  input.addEventListener('input', () => {
    const value = Number(input.value);
    show(value);
    config.onInput(value);
  });
  input.addEventListener('change', () => config.onCommit?.(Number(input.value)));
  input.disabled = config.disabled === true;
  show(config.value);
  if (config.blank !== undefined) {
    output.textContent = config.blank;
    input.removeAttribute('aria-valuetext');
  }
  config.follow?.(show);
  return el('div', { class: 'setting-slider' }, [input, output]);
}
