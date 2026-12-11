/** The hex digests the tests of the repo write down; one place for them. */
import { createHash } from 'node:crypto';

/** The lower-case hex SHA-256 of `data`. */
export function sha256Hex(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

/** The lower-case hex MD5 of `data` (the beatmap hash osu! uses). */
export function md5Hex(data: string | Uint8Array): string {
  return createHash('md5').update(data).digest('hex');
}
