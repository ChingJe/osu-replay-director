/**
 * Finding the SHA-256 hashes written in a file of text: how the files of the library's asset
 * folder (named by their hash) are traced to whatever refers to them, without knowing the shape
 * of what refers to them.
 */

import { createReadStream } from 'node:fs';

const HASH = /[0-9a-f]{64}/g;

/**
 * Adds every SHA-256 the text of `file` holds to `hashes`, reading it in pieces (a file of any
 * size): a hash cut between two pieces is found in the end of one joined to the next.
 */
export async function scanHashes(file: string, hashes: Set<string>): Promise<void> {
  let carried = '';
  for await (const piece of createReadStream(file, { encoding: 'utf-8' })) {
    const text = carried + (piece as string);
    for (const [hash] of text.matchAll(HASH)) hashes.add(hash);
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
