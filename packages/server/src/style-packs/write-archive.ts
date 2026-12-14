/**
 * Writing the files of one style as a `.ordstyle`: the same files always make the same bytes.
 * Shared by the command that packs a folder and by the drafts the application keeps.
 */

import { ZipStream, createArchiveFile } from '../fs/zip.ts';
import { hashFile } from '../fs/file-hash.ts';
import type { FolderPack } from './folder.ts';

/** The comment of an archive this application wrote: how it knows the file is its own. */
export const MADE_BY = 'osu-replay-director style-pack';

/**
 * Writes the files of a style (by name inside it, `style.json` first) as a `.ordstyle` at the new
 * file `place`; says the file's hash. The same files always make the same bytes.
 */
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
    for (const name of names) await zip.addDeflated(name, files.get(name)!);
    await zip.finish(MADE_BY);
    await handle.close();
  } catch (error) {
    await handle.close().catch(() => {});
    throw error;
  }
  return (await hashFile(place)).sha256;
}

/** Writes the files of one style as a `.ordstyle` at `place`; says the file's hash. */
export function writeStyleArchive(place: string, pack: FolderPack): Promise<string> {
  return writeArchiveOf(place, pack.files);
}
