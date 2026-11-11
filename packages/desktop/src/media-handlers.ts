/** The `media.*` channels: the main process keeps what the page makes of a media file's sound. */
import type { MediaChannels } from '@ord/core';
import type { PeaksStore } from '@ord/server';
import type { IpcHandlers } from './dispatcher.ts';

export interface MediaHandlerContext {
  peaks: PeaksStore;
}

export function createMediaHandlers(
  context: MediaHandlerContext,
): Pick<IpcHandlers, keyof MediaChannels> {
  return {
    'media.savePeaks': async ({ key, stream, window, peaks }) => {
      await context.peaks.save(key, stream, window, peaks);
      return null;
    },
  };
}
