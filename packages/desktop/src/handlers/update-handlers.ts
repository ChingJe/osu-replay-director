/** The `updates.*` channels: the update check answers them. */
import type { UpdateChannels } from '@ord/core';
import type { UpdateService } from '@ord/server';
import type { IpcHandlers } from '../ipc/dispatcher.ts';

export interface UpdateHandlerContext {
  updates: UpdateService;
}

export function createUpdateHandlers({
  updates,
}: UpdateHandlerContext): Pick<IpcHandlers, keyof UpdateChannels> {
  return {
    'updates.status': () => updates.status(),
    'updates.check': ({ manual }) => updates.check(manual),
    'updates.dismiss': ({ version }) => updates.dismiss(version),
  };
}
