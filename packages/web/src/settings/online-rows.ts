/** The rows of the osu! API category besides the connection. */

import { API_REFRESH_CHOICES_MS, DEFAULT_API_REFRESH_MS } from '@ord/core';
import { el } from '../dom.ts';
import { icon } from '../ui/icons.ts';
import { Select } from '../ui/select.ts';
import { createSwitch } from '../ui/switch.ts';
import { note } from './settings-context.ts';
import type { SettingsContext } from './settings-context.ts';

/** What the warning under the switch says; it shows while the switch is on. */
const AUTO_LOAD_WARNING =
  'Going through the beatmaps can use up the osu! API’s requests quickly: each difficulty you rest on costs one or two, and the app sends at most 30 a minute. Beyond that, loads queue up and slow down.';

export function sayWebsiteMissingControl(ctx: SettingsContext): HTMLElement {
  return createSwitch({
    label: 'Say when website data is missing',
    stateText: { on: 'On', off: 'Off' },
    checked: !ctx.prefs().hideWebsiteDataBadge,
    name: 'sayWebsiteMissing',
    onChange: (say) => ctx.update({ hideWebsiteDataBadge: !say }),
  });
}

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

/** A time of the choices as the list shows it: 15 minutes, 1 hour, 6 hours, 1 day, 1 week. */
export function refreshLabel(ms: number): string {
  const minutes = ms / 60_000;
  const [amount, unit] =
    minutes < 60
      ? [minutes, 'minute']
      : minutes < 24 * 60
        ? [minutes / 60, 'hour']
        : minutes < 7 * 24 * 60
          ? [minutes / (24 * 60), 'day']
          : [minutes / (7 * 24 * 60), 'week'];
  return `${amount} ${unit}${amount === 1 ? '' : 's'}`;
}

export function apiRefreshControl(ctx: SettingsContext): HTMLElement {
  return new Select<string>({
    label: 'Refresh online data',
    name: 'api-refresh',
    options: API_REFRESH_CHOICES_MS.map((ms) => ({
      value: String(ms),
      label: `${refreshLabel(ms)}${ms === DEFAULT_API_REFRESH_MS ? ' (default)' : ''}`,
    })),
    value: String(ctx.prefs().apiRefreshMs),
    onChange: (value) => ctx.update({ apiRefreshMs: Number(value) }),
  }).element;
}
