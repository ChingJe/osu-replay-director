/**
 * Finding the keys of files written in a file of text (the SHA-256 of a copy in the library's
 * asset folder, the `link-…` key of a file it points to): how the files are traced to whatever
 * refers to them, without knowing the shape of what refers to them.
 */

import { createReadStream } from 'node:fs';
import { assetKeysIn } from '@ord/core';

/** The keys that the file `name` holds. */
export interface NamedKeys {
  readonly name: string;
  readonly keys: ReadonlySet<string>;
}

/** The longest thing a finder of {@link scanHashes} looks for: what is carried between two pieces. */
const CARRIED = 63;

/**
 * Adds every key the text of `file` holds to `hashes`, reading it in pieces (a file of any
 * size): a key cut between two pieces is found in the end of one joined to the next. `find` says
 * what to look for in a text (the keys of files by default; it must not look for anything longer
 * than 64 characters).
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
