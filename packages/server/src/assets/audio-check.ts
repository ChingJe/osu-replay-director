// The check a sound file passes before the library keeps it. Nothing decodes it here: the page
// decodes it once when it is chosen (`decodeAudioData`), which also measures its length.

import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { AudioProblem, readAudio } from '@ord/core';
import type { AudioInfo } from '@ord/core';
import { OrdError } from '../errors.ts';
import { unreadableFile } from '../fs/open-failure.ts';

/**
 * Checks the sound file `file` and tells what it is; UNSUPPORTED_TYPE, with what is wrong, when
 * it is not a sound file taken, NOT_FOUND when it cannot be read, IN_USE when another program holds it.
 */
export function checkAudioFile(file: string): AudioInfo {
  let handle: number;
  try {
    handle = openSync(file, 'r');
  } catch (error) {
    throw unreadableFile(error);
  }
  try {
    const { size } = fstatSync(handle);
    return readAudio({
      length: size,
      read(at, count) {
        const part = new Uint8Array(count);
        let done = 0;
        while (done < count) {
          const read = readSync(handle, part, done, count - done, at + done);
          if (read === 0) throw new AudioProblem('The sound file is cut short.');
          done += read;
        }
        return part;
      },
    });
  } catch (error) {
    if (error instanceof AudioProblem) throw new OrdError('UNSUPPORTED_TYPE', error.message);
    throw error;
  } finally {
    closeSync(handle);
  }
}
