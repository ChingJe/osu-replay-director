/**
 * The notice of a newer version, shown once the library is up: the main process looks (at most
 * once a day, and not at all when the user turned the check off) and the page only tells what
 * it found, with the release's page to open and a way to stop hearing about that version. A
 * failed check shows nothing.
 */

import type { IpcRequest, IpcResponse, UpdateStatus } from '@ord/core';
import { call } from '../ipc.ts';
import { showToast } from '../ui/toast.ts';

/** How long the notice stays, ms: long enough to read it and decide, not a permanent banner. */
const NOTICE_MS = 20_000;

/** What `announceUpdate` uses; the page's own by default. */
export interface UpdateNoticeDeps {
  check(request: IpcRequest<'updates.check'>): Promise<IpcResponse<'updates.check'>>;
  dismiss(version: string): Promise<unknown>;
  show: typeof showToast;
  /** Opens `url` in the user's browser. */
  open(url: string): void;
}

const pageDeps: UpdateNoticeDeps = {
  check: (request) => call('updates.check', request),
  dismiss: (version) => call('updates.dismiss', { version }),
  show: showToast,
  open: (url) => {
    window.open(url, '_blank', 'noopener,noreferrer');
  },
};

/** Whether `status` has a newer version the user has not asked to stop hearing about. */
export function shouldAnnounce(status: UpdateStatus): boolean {
  return (
    status.enabled &&
    status.available !== null &&
    status.available.version !== status.dismissedVersion
  );
}

/** Looks for a newer version and tells the user when there is one; never throws. */
export async function announceUpdate(deps: UpdateNoticeDeps = pageDeps): Promise<void> {
  let status: UpdateStatus;
  try {
    status = await deps.check({ manual: false });
  } catch {
    return;
  }
  const { available } = status;
  if (!shouldAnnounce(status) || available === null) return;
  deps.show(`Version ${available.version} is available.`, 'info', {
    durationMs: NOTICE_MS,
    actions: [
      { label: 'Open release page', run: () => deps.open(available.url) },
      {
        label: 'Not for this version',
        run: () => {
          deps.dismiss(available.version).catch(() => {});
        },
      },
    ],
  });
}
