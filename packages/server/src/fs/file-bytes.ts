/**
 * A file read a part at a time, never held whole: its length and `read(at, count)`, which the
 * container readers of `@ord/core` take as their source. The file stays open until `close`.
 */

import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { VideoProblem } from '@ord/core';
import { unreadableFile } from './open-failure.ts';

export interface FileBytes {
  readonly length: number;
  read(at: number, count: number): Uint8Array;
}

export interface OpenedFile {
  readonly bytes: FileBytes;
  close(): void;
}

/**
 * Opens `file` for reading; NOT_FOUND when it cannot be read, IN_USE when another program holds it. `cutShort` is the sentence for a
 * file that gets shorter while it is read.
 */
export function openFileBytes(file: string, cutShort = 'The video file is cut short.'): OpenedFile {
  let handle: number;
  try {
    handle = openSync(file, 'r');
  } catch (error) {
    throw unreadableFile(error);
  }
  try {
    const { size } = fstatSync(handle);
    return {
      bytes: {
        length: size,
        read(at, count) {
          const part = new Uint8Array(count);
          let done = 0;
          while (done < count) {
            const read = readSync(handle, part, done, count - done, at + done);
            // The file got shorter while it was read.
            if (read === 0) throw new VideoProblem(cutShort);
            done += read;
          }
          return part;
        },
      },
      close: () => closeSync(handle),
    };
  } catch (error) {
    closeSync(handle);
    throw error;
  }
}
