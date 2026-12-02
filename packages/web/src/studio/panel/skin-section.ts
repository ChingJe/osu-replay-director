/**
 * The Project panel's "Skin & gameplay" section: the skin, the cursor size and the switches the
 * project keeps for its video (see `project/skin-gameplay.ts`), with a reset to the defaults in
 * Settings › Playback. The skin is the value of the top bar's Skin menu. Every change is one step
 * of the history; the cursor size slider makes its step when it is let go.
 */

import type { SkinInfo } from '@ord/core';
import { call } from '../../ipc.ts';
import { el } from '../../dom.ts';
import {
  SWITCH_ROWS,
  sameAsDefaults,
  skinGameplayActions,
  switchShown,
} from '../../project/skin-gameplay.ts';
import type { SkinDefaults, SkinGameplayActions, SwitchRow } from '../../project/skin-gameplay.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { skinOptions } from '../../skin/skin-options.ts';
import { icon } from '../../ui/icons.ts';
import { formRow } from '../../ui/options-form.ts';
import { Select } from '../../ui/select.ts';
import { slider } from '../../ui/slider.ts';
import { createSwitch } from '../../ui/switch.ts';
import { withTip } from './parts.ts';

const SECTION_TIP = 'Settings › Playback holds the defaults for new projects.';

/** The heading with the reset button at its right end. */
function heading(
  state: StudioState,
  defaults: SkinDefaults,
  actions: SkinGameplayActions,
): HTMLElement {
  const same = sameAsDefaults(state.committed, defaults);
  const reset = el('button', {
    class: 'btn btn--sm btn--ghost studio-sec__reset',
    attrs: {
      type: 'button',
      'data-studio': 'skin-reset',
      'aria-label': 'Reset skin and gameplay to the defaults',
    },
  });
  reset.append(icon('rotate-ccw', 'sm'));
  reset.disabled = same;
  reset.dataset.tip = same
    ? 'Same as the defaults in Settings › Playback'
    : 'Reset to the defaults in Settings › Playback';
  reset.addEventListener('click', () => actions.reset());
  const row = el(
    'div',
    { class: 'studio-sec studio-sec--tools', attrs: { 'data-studio': 'skin-section' } },
    [el('span', { text: 'Skin & gameplay' }), reset],
  );
  return withTip(row, SECTION_TIP);
}

/** The Skin row: the project's skin, as the top bar's Skin menu shows it. */
function skinRow(state: StudioState, actions: SkinGameplayActions): HTMLElement {
  const selected = state.committed.skinId;
  const select = new Select<string>({
    label: 'Skin',
    name: 'project-skin',
    small: true,
    options: skinOptions([], selected),
    value: selected,
    onChange: (skinId) => actions.chooseSkin(skinId),
  });
  // The list of skins comes from the library; the row names the skin meanwhile.
  void call('library.listSkins', {}).then(
    (skins: SkinInfo[]) => {
      if (!select.element.isConnected) return;
      select.setOptions(skinOptions(skins, selected));
      select.setValue(selected);
    },
    () => undefined,
  );
  return withTip(
    formRow('Skin', select.element, 'project:skin'),
    'Built-in skins and those of your osu! folders and library. The top bar’s Skin menu changes the same value.',
  );
}

/** The Cursor size row: the step is made when the slider is let go. */
function cursorRow(state: StudioState, actions: SkinGameplayActions): HTMLElement {
  const { gameplay } = state.committed;
  return withTip(
    formRow(
      'Cursor size',
      slider({
        name: 'project-cursor-size',
        label: 'Cursor size',
        min: 0.5,
        max: 2,
        step: 0.05,
        value: gameplay.cursorSize,
        format: (value) => `${value.toFixed(2)}×`,
        onInput: () => undefined,
        onCommit: (cursorSize) => actions.setCursorSize(cursorSize),
      }),
      'project:cursorSize',
    ),
    'Relative to the skin’s cursor.',
  );
}

function switchRow(state: StudioState, row: SwitchRow, actions: SkinGameplayActions): HTMLElement {
  const control = createSwitch({
    label: row.label,
    stateText: { on: '', off: '' },
    name: `project-${row.key}`,
    checked: switchShown(state.committed.gameplay, row),
    onChange: (on) => actions.setSwitch(row, on),
  });
  const line = formRow(row.label, control, `project:${row.key}`);
  line.classList.add('studio-row--switch');
  return withTip(line, row.tip);
}

/** The section's rows, heading first. */
export function skinSection(state: StudioState, defaults: SkinDefaults): HTMLElement[] {
  const actions = skinGameplayActions(state, () => defaults);
  return [
    heading(state, defaults, actions),
    skinRow(state, actions),
    cursorRow(state, actions),
    ...SWITCH_ROWS.map((row) => switchRow(state, row, actions)),
  ];
}
