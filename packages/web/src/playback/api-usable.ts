import type { OsuApiState } from '@ord/core';
import { call } from '../ipc.ts';

/** Credentials are stored: a request may still fail, but what the API client keeps is answered. */
export function isApiUsable(state: OsuApiState): boolean {
  return state === 'connected' || state === 'invalidCredentials' || state === 'unreachable';
}

export function askApiUsable(): Promise<boolean> {
  return call('osuApi.status', {}).then(
    ({ state }) => isApiUsable(state),
    () => false,
  );
}
