/** The switch component: an on/off control that takes effect at once (`role="switch"`). */

import { el } from '../dom.ts';

export interface SwitchConfig {
  readonly label: string;
  readonly checked: boolean;
  /** Value for automated tests (`data-switch`). */
  readonly name: string;
  onChange(checked: boolean): void;
}

/** A switch with its label on the right; clicking the label toggles it too. */
export function createSwitch(config: SwitchConfig): HTMLElement {
  const control = el('button', {
    class: 'switch',
    attrs: {
      type: 'button',
      role: 'switch',
      'aria-checked': String(config.checked),
      'aria-label': config.label,
      'data-switch': config.name,
    },
  });
  control.addEventListener('click', () => {
    const checked = control.getAttribute('aria-checked') !== 'true';
    control.setAttribute('aria-checked', String(checked));
    config.onChange(checked);
  });
  const text = el('span', { text: config.label });
  const row = el('span', { class: 'switch-row' }, [control, text]);
  // Clicking the text toggles as well.
  text.addEventListener('click', () => control.click());
  return row;
}
