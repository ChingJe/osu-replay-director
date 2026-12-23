import type { OsuApiState } from '@ord/core';
import { call } from '../ipc.ts';

/**
 * Whether online requests can be sent in `state`: credentials are stored. Requests may still
 * fail, and what the API client keeps of the website is answered all the same.
 */
export function isApiUsable(state: OsuApiState): boolean {
  return state === 'connected' || state === 'invalidCredentials' || state === 'unreachable';
}

/** Whether online requests can be sent now; false when the state cannot be told. */
export function askApiUsable(): Promise<boolean> {
  return call('osuApi.status', {}).then(
    ({ state }) => isApiUsable(state),
    () => false,
  );
}
