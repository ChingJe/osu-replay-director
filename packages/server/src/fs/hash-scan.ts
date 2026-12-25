// Finding the keys of files written in a file of text (the SHA-256 of a file of the asset folder,
// the `link-…` key of a linked one), without knowing the shape of what refers to them.

import { createReadStream } from 'node:fs';
import { assetKeysIn } from '@ord/core';

/** The longest thing a finder of {@link scanHashes} looks for: what is carried between two pieces. */
const CARRIED = 63;

/**
 * Read in pieces, so that a key cut between two pieces is found in the end of one joined to the
 * next: `find` (the keys of files by default) must not look for anything longer than 64 characters.
 */
export async function scanHashes(
  file: string,
  hashes: Set<string>,
  find: (text: string) => string[] = assetKeysIn,
): Promise<void> {
  let carried = '';
  for await (const piece of createReadStream(file, { encoding: 'utf-8' })) {
    const text = carried + (piece as string);
    for (const hash of find(text)) hashes.add(hash);
    carried = text.slice(-CARRIED);
  }
}

/**
 * {@link scanHashes}, except that a file that is gone (deleted meanwhile) holds none, unless
 * `whenGone` throws because it may only be out of reach (`requireReachable`).
 */
export async function scanHashesIfThere(
  file: string,
  hashes: Set<string>,
  whenGone: () => Promise<void>,
  find?: (text: string) => string[],
): Promise<void> {
  try {
    await scanHashes(file, hashes, find);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    await whenGone();
  }
}
