/**
 * The check a video passes before the library keeps it, whether the user added it or a style
 * layout preset brought it: core's `readVideo` reads its container (its kind by its first bytes, never
 * its name), finds its video track, codec, size and the place and time of every frame, and
 * applies the limits. The file is read a part at a time, never held whole. Nothing decodes it
 * here: the page checks that the browser can decode its codec (WebCodecs) before an element
 * uses it.
 */

import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { VideoProblem, readVideo } from '@ord/core';
import type { VideoInfo } from '@ord/core';
import { OrdError } from '../errors.ts';

/**
 * Checks the video file `file` and tells what it is; UNSUPPORTED_TYPE, with what is wrong, when
 * it is not a video taken, NOT_FOUND when it cannot be read.
 */
export function checkVideoFile(file: string): VideoInfo {
  let handle: number;
  try {
    handle = openSync(file, 'r');
  } catch (error) {
    throw new OrdError('NOT_FOUND', 'That file could not be read.', error);
  }
  try {
    const { size } = fstatSync(handle);
    return readVideo({
      length: size,
      read(at, count) {
        const part = new Uint8Array(count);
        let done = 0;
        while (done < count) {
          const read = readSync(handle, part, done, count - done, at + done);
          if (read === 0) throw new VideoProblem('The video file is cut short.');
          done += read;
        }
        return part;
      },
    }).info;
  } catch (error) {
    if (error instanceof VideoProblem) throw new OrdError('UNSUPPORTED_TYPE', error.message);
    throw error;
  } finally {
    closeSync(handle);
  }
}
