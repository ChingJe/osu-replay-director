/**
 * Whether the library screen can use the osu! API: the state is asked for once
 * (`osuApi.status`) and followed through `osuApi.changed`. Until the answer comes, and without
 * the bridge, the API counts as not set up. Also the note the online parts show instead of
 * their content while it is not set up, with the way to set it up.
 */

import type { OsuApiState, OsuApiStatus } from '@ord/core';
import { el } from '../dom.ts';
import { openManual } from '../help/manual.ts';
import { call, onEvent } from '../library/ipc.ts';
import { icon } from '../ui/icons.ts';

/** The manual's section on connecting the osu! API. */
export const API_TOPIC = 'osu-api';

/**
 * Whether online requests can be sent in `state`: credentials are stored. Requests may still
 * fail (the website refused them, or cannot be reached); each part shows that failure.
 */
export function isApiUsable(state: OsuApiState): boolean {
  return state === 'connected' || state === 'invalidCredentials' || state === 'unreachable';
}

/** Shows how to connect the osu! API: the manual's section on it. */
export function openApiSetup(): void {
  openManual(API_TOPIC);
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
    [icon('settings'), 'Set up osu! API…'],
  );
  setup.addEventListener('click', () => {
    // A dialog the note is in closes first: what opens would be behind it.
    setup.closest('dialog')?.close();
    openApiSetup();
  });
  const text =
    state === 'keychainUnavailable'
      ? 'This system offers no keychain to keep the osu! API secret in, so the API cannot be set up here.'
      : 'Connect your own osu! API application in the settings first; it takes a minute.';
  return el('div', { class: 'api-note', attrs: { 'data-state': 'api-missing' } }, [
    el('b', { text: 'osu! API required' }),
    el('span', { text: `${feature} ${text}` }),
    setup,
  ]);
}
