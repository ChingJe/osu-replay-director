/**
 * The General category's "Check for updates" row: the switch of the automatic check, what the
 * last check found with a link to the release when a newer version is out, and a button that
 * checks once now (disabled while the check is off: with it off the app sends no request).
 */

import type { UpdateStatus } from '@ord/core';
import { el } from '../dom.ts';
import { call } from '../ipc.ts';
import { ago } from '../time-ago.ts';
import { icon } from '../ui/icons.ts';
import { createSwitch } from '../ui/switch.ts';
import { actionButton, statusBadge } from './settings-context.ts';
import type { SettingsContext } from './settings-context.ts';

/** What the row says of the state of the check. */
export function updateStateText(status: UpdateStatus, now: number): string {
  if (!status.enabled) return 'Off. The app does not connect to look for updates.';
  const checked = status.checkedAt === null ? null : `checked ${ago(status.checkedAt, now)}`;
  if (status.available !== null) {
    return `Version ${status.available.version} is available (this is ${status.currentVersion}).`;
  }
  if (status.failed) {
    return `Could not look for updates just now${checked === null ? '' : ` (last ${checked})`}.`;
  }
  if (checked === null) return `Not checked yet (this is version ${status.currentVersion}).`;
  return `You have the latest version, ${status.currentVersion} (${checked}).`;
}

function stateBadge(status: UpdateStatus, now: number): HTMLElement {
  const text = updateStateText(status, now);
  if (!status.enabled) return statusBadge('off', text);
  if (status.available !== null) return statusBadge('ok', text);
  return statusBadge(status.failed ? 'bad' : 'off', text);
}

export function updateCheckControl(ctx: SettingsContext): HTMLElement {
  const status = ctx.data.updates;
  if (status === null) return el('span', { class: 'spinner' });
  const toggle = createSwitch({
    label: 'Check for updates',
    stateText: { on: 'On', off: 'Off' },
    checked: status.enabled,
    name: 'updateCheck',
    onChange: (enabled) => {
      call('updates.configure', { enabled })
        .then((next) => {
          ctx.data.updates = next;
          ctx.refreshRow('update-check');
          ctx.refreshRow('privacy');
        })
        .catch((error: unknown) => {
          ctx.report(error);
          ctx.refreshRow('update-check');
        });
    },
  });
  const checkNow = actionButton([icon('refresh-cw'), 'Check now'], 'check-updates', () => {
    checkNow.disabled = true;
    call('updates.check', { manual: true })
      .then((next) => {
        ctx.data.updates = next;
      })
      .catch((error: unknown) => ctx.report(error))
      .finally(() => ctx.refreshRow('update-check'));
  });
  checkNow.disabled = !status.enabled;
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
