/** Hashing a whole file, streamed (a file of any size). */

import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';

/** The SHA-256 (lower-case hex) and the size in bytes of the file `file`. */
export async function hashFile(file: string): Promise<{ sha256: string; bytes: number }> {
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const chunk of createReadStream(file) as AsyncIterable<Buffer>) {
    hash.update(chunk);
    bytes += chunk.length;
  }
  return { sha256: hash.digest('hex'), bytes };
}
