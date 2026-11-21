/** Reading a whole file that must not be larger than a limit. */

import { open } from 'node:fs/promises';
import { OrdError } from '../errors.ts';

/**
 * Reads a whole file, refusing one larger than `maxBytes` with the error `tooLarge` makes. At
 * most one byte more than the size the file had when it was opened is read, so the limit holds
 * even if the file grows meanwhile; a file that grew is refused.
 */
export async function readFileWithin(
  filePath: string,
  maxBytes: number,
  tooLarge: () => OrdError,
): Promise<Uint8Array> {
  const handle = await open(filePath, 'r');
  try {
    const { size } = await handle.stat();
    if (size > maxBytes) throw tooLarge();
    const buffer = new Uint8Array(Math.min(size, maxBytes) + 1);
    let length = 0;
    for (;;) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
      if (bytesRead === 0) break;
      length += bytesRead;
      if (length > maxBytes) throw tooLarge();
      if (length === buffer.length) {
        throw new OrdError('BAD_REQUEST', 'The file changed while it was being read.');
      }
    }
    return buffer.subarray(0, length);
  } finally {
    await handle.close();
  }
}
