/** The switch component: an on/off control that takes effect at once (`role="switch"`). */

import { el } from '../dom.ts';

export interface SwitchConfig {
  readonly label: string;
  /**
   * Text shown beside the switch for each state, in place of `label` (which then only names it
   * for assistive technology); follows the switch as it is toggled.
   */
  readonly stateText?: { readonly on: string; readonly off: string };
  readonly checked: boolean;
  /**
   * The switch stands for several things that differ: it is neither on nor off (`aria-checked`
   * `mixed`, a dash beside it) until clicked, which turns them all on.
   */
  readonly mixed?: boolean;
  /** The switch cannot be changed (the reason is the tooltip of the row). */
  readonly disabled?: boolean;
  /** A tooltip for the whole row. */
  readonly tip?: string;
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
      'aria-checked': config.mixed === true ? 'mixed' : String(config.checked),
      'aria-label': config.label,
      'data-switch': config.name,
      'data-focus-key': config.name,
    },
  });
  control.disabled = config.disabled === true;
  const shown = (checked: boolean): string =>
    config.stateText === undefined
      ? config.label
      : checked
        ? config.stateText.on
        : config.stateText.off;
  const text = el('span', { text: config.mixed === true ? '—' : shown(config.checked) });
  control.addEventListener('click', () => {
    const checked = control.getAttribute('aria-checked') !== 'true';
    control.setAttribute('aria-checked', String(checked));
    text.textContent = shown(checked);
    config.onChange(checked);
  });
  const row = el(
    'span',
    {
      class: 'switch-row',
      ...(config.tip === undefined ? {} : { attrs: { 'data-tip': config.tip } }),
    },
    [control, text],
  );
  // Clicking the text toggles as well.
  text.addEventListener('click', () => control.click());
  return row;
}
