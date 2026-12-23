/**
 * Whether the library screen can use the osu! API: the state is asked for once
 * (`osuApi.status`) and followed through `osuApi.changed`. Until the answer comes, and without
 * the bridge, the API counts as not set up. Also the note the online parts show instead of
 * their content while it is not set up, with the way to set it up.
 */

import { madeByNewer } from '@ord/core';
import type { OsuApiState, OsuApiStatus } from '@ord/core';
import { el } from '../../dom.ts';
import { call, onEvent } from '../../ipc.ts';
import { openSettings } from '../../settings/settings-screen.ts';
import { icon } from '../../ui/icons.ts';

/**
 * Whether online requests can be sent in `state`: credentials are stored. Requests may still
 * fail (the website refused them, or cannot be reached); each part shows that failure.
 */
export function isApiUsable(state: OsuApiState): boolean {
  return state === 'connected' || state === 'invalidCredentials' || state === 'unreachable';
}

/** Shows where to connect the osu! API: the settings' osu! API category. */
function openApiSetup(): void {
  openSettings('api');
}

export class ApiAccess {
  private status: OsuApiStatus | null = null;
  private readonly stop: () => void;

  /** `onChange` runs whenever the state changes. */
  constructor(onChange: () => void) {
    const apply = (status: OsuApiStatus): void => {
      const before = this.state;
      this.status = status;
      if (this.state !== before) onChange();
    };
    this.stop = onEvent(window.ord, 'osuApi.changed', apply);
    if (window.ord) {
      call('osuApi.status', {}).then(apply, (error: unknown) => console.error(error));
    }
  }

  get state(): OsuApiState {
    return this.status?.state ?? 'notConfigured';
  }

  get usable(): boolean {
    return isApiUsable(this.state);
  }

  dispose(): void {
    this.stop();
  }
}

/**
 * The note shown in place of an online part while the API is not set up: what `feature` does,
 * that it needs the API, and the button that shows how to set it up. With no keychain on the
 * system, the API cannot be set up at all, and the note says so.
 */
export function apiSetupNote(state: OsuApiState, feature: string): HTMLElement {
  const setup = el(
    'button',
    { class: 'btn btn--sm', attrs: { type: 'button', 'data-action': 'api-setup' } },
    [icon('key-round'), 'Set up osu! API…'],
  );
  setup.addEventListener('click', () => {
    // A dialog the note is in closes first: what opens would be behind it.
    setup.closest('dialog')?.close();
    openApiSetup();
  });
  const text =
    state === 'keychainUnavailable'
      ? 'This system offers no keychain to keep the osu! API secret in, so the API cannot be set up here.'
      : state === 'newerFile'
        ? madeByNewer('The file with your osu! API credentials')
        : 'Connect your own osu! API application in the settings first; it takes a minute.';
  return el('div', { class: 'api-note', attrs: { 'data-state': 'api-missing' } }, [
    el('b', { text: 'osu! API required' }),
    el('span', { text: `${feature} ${text}` }),
    setup,
  ]);
}
