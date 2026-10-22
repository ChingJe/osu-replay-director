/** Reading and validating an `.osr` replay file before it is imported. */

import { open } from 'node:fs/promises';
import { ReplayParseError, parseOsr } from '@ord/core';
import type { Replay } from '@ord/core';
import { OrdError } from '../errors.ts';

/** The error of a replay larger than the import limit. */
export function replayTooLarge(maxBytes: number): OrdError {
  const megabyte = 1024 * 1024;
  const limit =
    maxBytes % megabyte === 0
      ? `${maxBytes / megabyte} MB`
      : `${maxBytes.toLocaleString('en')} bytes`;
  return new OrdError('FILE_TOO_LARGE', `Replay files larger than ${limit} are not imported.`);
}

/**
 * Reads a whole replay file, refusing one larger than `maxBytes`. At most one
 * byte more than the size the file had when it was opened is read, so the
 * limit holds even if the file grows meanwhile; a file that grew is refused.
 */
export async function readReplayFile(filePath: string, maxBytes: number): Promise<Uint8Array> {
  const handle = await open(filePath, 'r');
  try {
    const { size } = await handle.stat();
    if (size > maxBytes) throw replayTooLarge(maxBytes);
    const buffer = new Uint8Array(Math.min(size, maxBytes) + 1);
    let length = 0;
    for (;;) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
      if (bytesRead === 0) break;
      length += bytesRead;
      if (length > maxBytes) throw replayTooLarge(maxBytes);
      if (length === buffer.length) {
        throw new OrdError('BAD_REQUEST', 'The file changed while it was being read.');
      }
    }
    return buffer.subarray(0, length);
  } finally {
    await handle.close();
  }
}

/**
 * Parses a replay to validate it. A file that is not a readable osu!standard
 * replay becomes an `INVALID_REPLAY` error with the parser's message (which
 * describes the file's contents, never its path).
 */
export function parseReplay(bytes: Uint8Array): Replay {
  try {
    return parseOsr(bytes);
  } catch (error) {
    if (error instanceof ReplayParseError) {
      throw new OrdError('INVALID_REPLAY', `Not a valid replay: ${error.message}`, error);
    }
    throw error;
  }
}
