/** Reading and validating an `.osr` replay file before it is imported. */

import { ReplayParseError, formatWholeNumber, parseOsr } from '@ord/core';
import type { Replay } from '@ord/core';
import { OrdError } from '../errors.ts';
import { readFileWithin } from './capped-read.ts';

/** The error of a replay larger than the import limit. */
export function replayTooLarge(maxBytes: number): OrdError {
  const megabyte = 1024 * 1024;
  const limit =
    maxBytes % megabyte === 0
      ? `${maxBytes / megabyte} MB`
      : `${formatWholeNumber(maxBytes)} bytes`;
  return new OrdError('FILE_TOO_LARGE', `Replay files larger than ${limit} are not imported.`);
}

/** Reads a whole replay file, refusing one larger than `maxBytes`. */
export function readReplayFile(filePath: string, maxBytes: number): Promise<Uint8Array> {
  return readFileWithin(filePath, maxBytes, () => replayTooLarge(maxBytes));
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
