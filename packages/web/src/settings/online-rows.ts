/**
 * The row of the osu! API category that chooses how the library's online leaderboard is
 * loaded: when "Load leaderboard" is pressed (the default), or by itself as the selection rests
 * on a difficulty.
 */

import { el } from '../dom.ts';
import { icon } from '../ui/icons.ts';
import { createSwitch } from '../ui/switch.ts';
import { note } from './settings-context.ts';
import type { SettingsContext } from './settings-context.ts';

/** What the warning under the switch says; it shows while the switch is on. */
export const AUTO_LOAD_WARNING =
  'Going through the beatmaps can use up the osu! API’s requests quickly: each difficulty you rest on costs one or two, and the app sends at most 30 a minute. Beyond that, loads queue up and slow down.';

export function autoLoadLeaderboardControl(ctx: SettingsContext): HTMLElement {
  const warning = note('warning', [
    icon('triangle-alert'),
    el('span', { text: AUTO_LOAD_WARNING }),
  ]);
  const show = (on: boolean): void => {
    warning.hidden = !on;
  };
  show(ctx.prefs().songSelect.autoLoadLeaderboard);
  const toggle = createSwitch({
    label: 'Auto-load leaderboards',
    stateText: { on: 'On', off: 'Off' },
    checked: ctx.prefs().songSelect.autoLoadLeaderboard,
    name: 'autoLoadLeaderboard',
    onChange: (autoLoadLeaderboard) => {
      show(autoLoadLeaderboard);
      ctx.update({ songSelect: { ...ctx.prefs().songSelect, autoLoadLeaderboard } });
    },
  });
  return el('div', { class: 'setting-stack' }, [toggle, warning]);
}
