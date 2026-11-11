/**
 * Finding the keys of files written in a file of text (the SHA-256 of a copy in the library's
 * asset folder, the `link-…` key of a file it points to): how the files are traced to whatever
 * refers to them, without knowing the shape of what refers to them.
 */

import { createReadStream } from 'node:fs';
import { assetKeysIn } from '@ord/core';

/**
 * Adds every key the text of `file` holds to `hashes`, reading it in pieces (a file of any
 * size): a key cut between two pieces is found in the end of one joined to the next.
 */
export async function scanHashes(file: string, hashes: Set<string>): Promise<void> {
  let carried = '';
  for await (const piece of createReadStream(file, { encoding: 'utf-8' })) {
    const text = carried + (piece as string);
    for (const hash of assetKeysIn(text)) hashes.add(hash);
    carried = text.slice(-63);
  }
}

/** {@link scanHashes}, except that a file that is gone (deleted meanwhile) holds none. */
export async function scanHashesIfThere(file: string, hashes: Set<string>): Promise<void> {
  try {
    await scanHashes(file, hashes);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}
