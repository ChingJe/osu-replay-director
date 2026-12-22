import path from 'node:path';
import { OrdError } from '@ord/server';

/**
 * Opens a video in the system's player. `openPath` is Electron's `shell.openPath`, which starts a
 * program as readily as a player and resolves to an empty string or to what went wrong.
 */
export async function playVideo(
  file: string,
  openPath: (file: string) => Promise<string>,
): Promise<void> {
  if (path.extname(file).toLowerCase() !== '.mp4') throw new Error('Only a video can be played.');
  const problem = await openPath(file);
  if (problem !== '') throw new OrdError('NO_PLAYER', 'No program opened the video.', problem);
}
