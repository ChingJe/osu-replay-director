// Writing one style's files as a `.ordstyle`: the same files always make the same bytes.

import { STYLE_PACK_LIMITS } from '@ord/core';
import { ZipStream, createArchiveFile, packedData } from '../fs/zip.ts';
import { hashFile } from '../fs/file-hash.ts';
import type { FolderPack } from './folder.ts';

/** The comment of an archive this application wrote: how it knows the file is its own. */
export const MADE_BY = 'osu-replay-director style-pack';

/** Resolves with the SHA-256 of the new file `place`. */
export async function writeArchiveOf(
  place: string,
  files: ReadonlyMap<string, Uint8Array>,
): Promise<string> {
  const handle = await createArchiveFile(place);
  try {
    const zip = new ZipStream(handle);
    const names = [...files.keys()].sort((a, b) =>
      a === 'style.json' ? -1 : b === 'style.json' ? 1 : a < b ? -1 : 1,
    );
    for (const name of names) {
      await zip.addDeflated(name, files.get(name)!, { storeOverRatio: true });
    }
    await zip.finish(MADE_BY);
    await handle.close();
  } catch (error) {
    await handle.close().catch(() => {});
    throw error;
  }
  return (await hashFile(place)).sha256;
}

export function writeStyleArchive(place: string, pack: FolderPack): Promise<string> {
  return writeArchiveOf(place, pack.files);
}

function megabytes(bytes: number): string {
  const value = Math.round((bytes / (1024 * 1024)) * 10) / 10;
  return `${value} MB`;
}

/** The packed size of `files` when it may be above a pack file's limit; null when it cannot be. */
export function packedBytesIfLarge(files: ReadonlyMap<string, Uint8Array>): number | null {
  const limit = STYLE_PACK_LIMITS.zipBytes;
  let raw = 0;
  for (const content of files.values()) raw += content.length;
  // Deflating can make incompressible data a little larger, and each entry has two headers.
  if (raw * 1.001 + files.size * 4096 < limit) return null;
  let total = 22 + MADE_BY.length;
  for (const [name, content] of files) {
    total += 76 + 2 * Buffer.byteLength(name) + packedData(content, true).packed.length;
  }
  return total;
}

export function tooLarge(packed: number): string {
  return `its files take ${megabytes(packed)} packed, and a style may take ${megabytes(STYLE_PACK_LIMITS.zipBytes)} at most; make the pictures or fonts smaller`;
}
