import type { OsuApiState } from '@ord/core';

/** Credentials are stored: a request may still fail, but what the API client keeps is answered. */
export function isApiUsable(state: OsuApiState): boolean {
  return state === 'connected' || state === 'invalidCredentials' || state === 'unreachable';
}
