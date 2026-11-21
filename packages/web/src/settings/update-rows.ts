/**
 * The General category's "Check for updates" row: the switch of the automatic check, what the
 * last check found with a link to the release when a newer version is out, and a button that
 * checks once now (disabled while the check is off: with it off the app sends no request).
 */

import type { UpdateStatus } from '@ord/core';
import { el } from '../dom.ts';
import { call } from '../ipc.ts';
import { flushPrefs } from '../prefs/prefs-store.ts';
import { ago } from '../time-ago.ts';
import { icon } from '../ui/icons.ts';
import { createSwitch } from '../ui/switch.ts';
import { actionButton, statusBadge } from './settings-context.ts';
import type { SettingsContext } from './settings-context.ts';

/** How long "Check now" is out of reach after it was used, ms (the main process holds to it too). */
const COOLDOWN_MS = 60_000;
/** When "Check now" is available again; 0 when it is. */
let coolingUntil = 0;

/** What the row says of the state of the check. */
export function updateStateText(status: UpdateStatus, now: number): string {
  if (!status.enabled) return 'Off. The app does not connect to look for updates.';
  const checked = status.checkedAt === null ? null : `checked ${ago(status.checkedAt, now)}`;
  if (status.available !== null) {
    return `Version ${status.available.version} is available (this is ${status.currentVersion}).`;
  }
  if (status.failed) return 'Last check failed — will try again later.';
  if (checked === null) return `Not checked yet (this is version ${status.currentVersion}).`;
  return `You have the latest version, ${status.currentVersion} (${checked}).`;
}

/** The failure of a check in the background is not an error of the user's: it shows as plain text. */
function stateBadge(status: UpdateStatus, now: number): HTMLElement {
  const text = updateStateText(status, now);
  return statusBadge(status.enabled && status.available !== null ? 'ok' : 'off', text);
}

export function updateCheckControl(ctx: SettingsContext): HTMLElement {
  const known = ctx.data.updates;
  if (known === null) return el('span', { class: 'spinner' });
  // The switch is a setting (written a moment after it changes), so the page's own value shows.
  const enabled = ctx.prefs().updateCheck;
  const status: UpdateStatus = { ...known, enabled };
  const toggle = createSwitch({
    label: 'Check for updates',
    stateText: { on: 'On', off: 'Off' },
    checked: enabled,
    name: 'updateCheck',
    onChange: (updateCheck) => {
      ctx.update({ updateCheck });
      ctx.refreshRow('update-check');
      ctx.refreshRow('privacy');
    },
  });
  const cooling = Date.now() < coolingUntil;
  const checkNow = actionButton([icon('refresh-cw'), 'Check now'], 'check-updates', () => {
    checkNow.disabled = true;
    coolingUntil = Date.now() + COOLDOWN_MS;
    // The main process reads the switch from the settings file: it has to be written first.
    flushPrefs()
      .then(() => call('updates.check', { manual: true }))
      .then((next) => {
        ctx.data.updates = next;
      })
      .catch((error: unknown) => ctx.report(error))
      .finally(() => ctx.refreshRow('update-check'));
  });
  checkNow.disabled = !enabled || cooling;
  if (cooling) {
    // Offered again when the minute is over, if the settings are still open.
    const timer = window.setTimeout(
      () => ctx.refreshRow('update-check'),
      coolingUntil - Date.now(),
    );
    ctx.signal.addEventListener('abort', () => window.clearTimeout(timer), { once: true });
  }
  const actions: HTMLElement[] = [checkNow];
  if (status.available !== null) {
    actions.unshift(
      el(
        'a',
        {
          class: 'btn btn--sm btn--primary',
          attrs: {
            href: status.available.url,
            target: '_blank',
            rel: 'noreferrer',
            'data-action': 'open-release',
          },
        },
        [icon('external-link'), 'Open the release page'],
      ),
    );
  }
  return el('div', { class: 'setting-stack' }, [
    toggle,
    el('div', { class: 'setting-path-row', attrs: { 'data-field': 'update-state' } }, [
      stateBadge(status, Date.now()),
    ]),
    el('div', { class: 'setting-actions' }, actions),
  ]);
}
