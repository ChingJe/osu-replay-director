/**
 * Packing a folder of styles into the file the application installs: a `.ordstyle` for a style
 * folder, a `.ordlayout` for a look folder. The folder is checked first, with the checks the
 * installer runs, and nothing is written while it has a problem. The file is written to a
 * temporary file beside the target, which then takes its place; an existing file is replaced only
 * when an earlier run of this command made it (the archive says so in its comment), so a file
 * somebody else made, or the folder's own work, is never written over.
 */

import { mkdtemp, open, readdir, rename, rm } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { lookFolderToPreset } from '@ord/core/style-folders';
import type { FolderStyle } from '@ord/core/style-folders';
import { OrdError } from '../errors.ts';
import { ZipStream, createArchiveFile, removeFailedWrite } from '../fs/zip.ts';
import { hashFile } from '../fs/file-hash.ts';
import { writeLayoutPresetArchive } from '../layout-presets/archive.ts';
import type { FolderPack, FolderProblem } from '../style-packs/folder.ts';
import { checkStyleTarget } from './style-check.ts';

/** The comment of an archive this command wrote: how it knows the file is its own. */
const MADE_BY = 'osu-replay-director style-pack';

export interface PackResult {
  /** The file written; null when the folder has problems. */
  file: string | null;
  kind: 'style' | 'look';
  problems: FolderProblem[];
  /** How many styles the file holds. */
  styles: number;
  /** What the check of the folder warns of; a warning does not stop the file being written. */
  warnings: FolderProblem[];
}

/** Whether `file` ends with the comment this command writes. */
async function madeHere(file: string): Promise<boolean> {
  const handle = await open(file, 'r');
  try {
    const { size } = await handle.stat();
    const length = 22 + MADE_BY.length;
    if (size < length) return false;
    const tail = Buffer.alloc(length);
    await handle.read(tail, 0, length, size - length);
    return (
      tail.readUInt32LE(0) === 0x06054b50 &&
      tail.readUInt16LE(20) === MADE_BY.length &&
      tail.toString('ascii', 22) === MADE_BY
    );
  } finally {
    await handle.close();
  }
}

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

/**
 * Whether `file` is `folder` or lies in it. A file on another drive of Windows has no relative
 * path from the folder (`path.relative` gives its absolute one), and is outside it.
 *
 * @internal The tests give it the rules of Windows paths.
 */
export function isInside(
  folder: string,
  file: string,
  paths: Pick<typeof path, 'relative' | 'isAbsolute' | 'sep'> = path,
): boolean {
  const relative = paths.relative(folder, file);
  if (relative === '' || paths.isAbsolute(relative)) return relative === '';
  return relative.split(paths.sep)[0] !== '..';
}

/** Removes what an earlier run of this command left beside `file` when it stopped half way. */
async function removeLeftovers(file: string): Promise<void> {
  const prefix = `${path.basename(file)}.ord-tmp-`;
  const names = await readdir(path.dirname(file)).catch(() => [] as string[]);
  for (const name of names) {
    if (name.startsWith(prefix)) {
      await rm(path.join(path.dirname(file), name), { force: true }).catch(() => {});
    }
  }
}

/** Where the file goes when no place is given: beside the folder, named after it. */
function defaultPackFile(target: string, kind: 'style' | 'look'): string {
  const trimmed = target.replace(/[\\/]+$/, '');
  return `${trimmed}.${kind === 'style' ? 'ordstyle' : 'ordlayout'}`;
}

/**
 * Packs the folder `target` into `out` (the default place when null). NOT_FOUND or BAD_REQUEST
 * for a target that is no folder, BAD_REQUEST for a place that is not the command's to write.
 */
export async function packStyleFolder(
  target: string,
  out: string | null,
  made: { appVersion: string; now: Date },
): Promise<PackResult> {
  const check = await checkStyleTarget(target, true);
  const folder = check.folder;
  if (folder === undefined || check.kind === 'style file' || check.kind === 'layout file') {
    throw new OrdError('BAD_REQUEST', 'Give a folder to pack.');
  }
  const kind = folder.kind;
  if (check.problems.length > 0) {
    return {
      file: null,
      kind,
      problems: check.problems,
      styles: folder.packs.size,
      warnings: check.warnings ?? [],
    };
  }
  const file = path.resolve(out ?? defaultPackFile(target, kind));
  const wanted = kind === 'style' ? '.ordstyle' : '.ordlayout';
  if (path.extname(file).toLowerCase() !== wanted) {
    throw new OrdError('BAD_REQUEST', `The file of a ${kind} folder ends with ${wanted}.`);
  }
  if (isInside(path.resolve(target), file)) {
    throw new OrdError('BAD_REQUEST', 'Give a file outside the folder being packed.');
  }
  const existing = await open(file, 'r').then(
    (handle) => handle.close().then(() => true),
    () => false,
  );
  if (existing && !(await madeHere(file).catch(() => false))) {
    throw new OrdError(
      'BAD_REQUEST',
      `${file} exists and was not made by this command; give another file name or remove it.`,
    );
  }
  await removeLeftovers(file);
  const scratch = await mkdtemp(path.join(os.tmpdir(), 'ord-style-pack-'));
  const temporary = `${file}.ord-tmp-${randomBytes(6).toString('hex')}`;
  try {
    if (kind === 'style') {
      const [pack] = [...folder.packs.values()];
      await writeStyleArchive(temporary, pack!);
    } else {
      const styles = new Map<string, FolderStyle>();
      const sources = new Map<string, string>();
      for (const [name, pack] of folder.packs) {
        const place = path.join(scratch, `${name.replaceAll('/', '-')}.ordstyle`);
        const sha256 = await writeStyleArchive(place, pack);
        sources.set(sha256, place);
        styles.set(name, { manifest: pack.pack.manifest, needs: pack.pack.needs, sha256 });
      }
      const preset = lookFolderToPreset(
        { layout: folder.layout!, styles },
        { appVersion: made.appVersion, createdAt: made.now.toISOString() },
      );
      await writeLayoutPresetArchive(
        temporary,
        preset,
        () => {
          throw new OrdError('NOT_FOUND', 'A look folder packs no media files.');
        },
        (pack) => {
          const place = sources.get(pack.sha256);
          if (place === undefined) throw new OrdError('NOT_FOUND', `${pack.id} is not packed.`);
          return place;
        },
        () => {},
        MADE_BY,
      );
    }
    await rename(temporary, file);
  } catch (error) {
    await removeFailedWrite(temporary, () => {});
    throw error;
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
  return { file, kind, problems: [], styles: folder.packs.size, warnings: check.warnings ?? [] };
}
