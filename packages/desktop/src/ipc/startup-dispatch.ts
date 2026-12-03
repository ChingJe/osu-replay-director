/**
 * The dispatcher as the page sees it before the services exist: a call waits until the real
 * dispatcher is ready (`createStartupGate`), then goes through it. The window is shown while the
 * services are still being built, so the page may already ask; a wait that runs out answers with
 * an error saying what was waited for.
 */
import type { IpcResult } from '@ord/core';
import { StartupTimeoutError } from '../app/startup-gate.ts';
import type { StartupGate } from '../app/startup-gate.ts';
import type { Dispatch } from './dispatcher.ts';

export function startupDispatch(gate: StartupGate<Dispatch>): Dispatch {
  return async (channel, request): Promise<IpcResult<unknown>> => {
    let dispatch: Dispatch;
    try {
      dispatch = await gate.wait();
    } catch (error) {
      if (!(error instanceof StartupTimeoutError)) throw error;
      return { ok: false, error: { code: 'INTERNAL', message: error.message } };
    }
    return dispatch(channel, request);
  };
}
