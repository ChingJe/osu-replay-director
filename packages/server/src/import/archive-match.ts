import type { FileHandle } from 'node:fs/promises';
import { open, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { crc32 } from 'node:zlib';
import yauzl from 'yauzl';
import { NO_VIDEOS, extractedSegments, readEntries } from './extract.ts';
import type { KeptVideos } from './extract.ts';
import type { ImportLimits } from '../model/limits.ts';

/** How much of the archive one read fetches ahead, so the directory is read in few calls. */
const WINDOW_BYTES = 1024 * 1024;

/**
 * Reads an archive through one cached window. yauzl reads each directory record with two
 * small reads of its own, which for a skin with thousands of files costs far more than the
 * comparison; the records lie one after the other, so nearly every read hits the window.
 */
class WindowedReader extends yauzl.RandomAccessReader {
  private readonly handle: FileHandle;
  private windowStart = 0;
  private window = Buffer.alloc(0);

  constructor(handle: FileHandle) {
    super();
    this.handle = handle;
  }

  override _readStreamForRange(start: number, end: number): Readable {
    return Readable.from(this.range(start, end), { objectMode: false });
  }

  private async *range(start: number, end: number): AsyncGenerator<Buffer> {
    const windowEnd = this.windowStart + this.window.length;
    if (start < this.windowStart || end > windowEnd) {
      const length = Math.max(end - start, WINDOW_BYTES);
      const { buffer, bytesRead } = await this.handle.read(Buffer.alloc(length), 0, length, start);
      this.windowStart = start;
      this.window = buffer.subarray(0, bytesRead);
    }
    yield this.window.subarray(start - this.windowStart, end - this.windowStart);
  }
}

/** How many files are looked at at once: the file system answers many small requests faster in parallel. */
const PARALLEL_FILES = 16;

/** Whether `test` holds for every item; runs up to {@link PARALLEL_FILES} at once and stops at the first false. */
async function everyInParallel<T>(
  items: readonly T[],
  test: (item: T) => Promise<boolean>,
): Promise<boolean> {
  let next = 0;
  let result = true;
  const worker = async (): Promise<void> => {
    while (result && next < items.length) {
      const item = items[next++] as T;
      if (!(await test(item))) result = false;
    }
  };
  await Promise.all(Array.from({ length: PARALLEL_FILES }, worker));
  return result;
}

/** The files below `dir` (relative, `/`-separated), leaving out those `ignore` names. */
async function folderFiles(
  dir: string,
  ignore: (relativePath: string) => boolean,
): Promise<Set<string>> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return new Set(
    entries
      .filter((entry) => entry.isFile())
      .map((entry) =>
        path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'),
      )
      .filter((name) => !ignore(name)),
  );
}

/** The archive's entries that extraction writes, under the paths they are written to. */
async function extractedEntries(
  handle: FileHandle,
  limits: ImportLimits,
  kept: KeptVideos,
): Promise<Map<string, yauzl.Entry> | null> {
  const { size } = await handle.stat();
  const zip = await yauzl.fromRandomAccessReaderPromise(new WindowedReader(handle), size, {
    lazyEntries: true,
    autoClose: false,
    decodeStrings: false,
  });
  const entries = new Map<string, yauzl.Entry>();
  let totalBytes = 0;
  let doubtful = false;
  try {
    await readEntries(zip, async (entry) => {
      const segments = extractedSegments(entry, kept);
      if (segments === null || doubtful) return;
      const key = segments.join('/');
      // An entry spelt twice, or one whose data cannot be read back: let the import decide.
      if (entries.has(key) || entry.isEncrypted()) doubtful = true;
      entries.set(key, entry);
      totalBytes += entry.uncompressedSize;
    });
  } finally {
    zip.close();
  }
  const withinLimits =
    entries.size <= limits.maxExtractedFiles && totalBytes <= limits.maxExtractedBytes;
  return doubtful || !withinLimits ? null : entries;
}

/** An archive entry under the path it has once extracted, and whether it is a kept video. */
interface ArchivedFile {
  entry: yauzl.Entry;
  /** The path of the entry in the archive. */
  archivePath: string;
  video: boolean;
}

/**
 * Whether a file is a storyboard (`.osb`), the one file imports of earlier versions left out of a
 * set: one the folder lacks can be added alone.
 */
function isStoryboardFileName(name: string): boolean {
  return path.extname(name).toLowerCase() === '.osb';
}

/**
 * The entries under the paths they have once a single top-level folder that holds them all
 * is unwrapped (one level, as the import does).
 */
function unwrapped(entries: Map<string, yauzl.Entry>, kept: KeptVideos): Map<string, ArchivedFile> {
  const names = [...entries.keys()];
  const first = names[0]?.split('/')[0];
  const wrapped = first !== undefined && names.every((name) => name.startsWith(`${first}/`));
  return new Map(
    [...entries].map(([name, entry]) => [
      wrapped ? name.slice(first.length + 1) : name,
      { entry, archivePath: name, video: kept.has(name) },
    ]),
  );
}

/**
 * A file the folder lacks that can be added alone: a kept video, or a storyboard. Where it is in
 * the archive and where it belongs in the folder.
 */
export interface MissingFile {
  archivePath: string;
  /** `/`-separated, relative to the folder. */
  folderPath: string;
  kind: 'video' | 'storyboard';
}

/**
 * Whether extracting the archive `zipPath` would give the files below `dir` (apart from those
 * `ignore` names), without extracting it: an archive imported again is recognised quickly. The
 * folder may lack some of the videos in `kept` and, with `storyboards`, any storyboard (`.osb`,
 * which a beatmap set imported by an earlier version lacks); they are the answer (empty when it
 * holds exactly what extraction gives). Null when it differs in any other way, or when there is
 * any doubt. Mirrors `extractArchive` followed by unwrapping a single top-level folder.
 *
 * Only the archive's directory is read. Every file must be there under the same name and
 * size, and the CRC-32 of the stored file must equal the one the archive records for it. A
 * file that differs in content but matches both size and CRC-32 would be missed; that does not
 * happen by accident, and the import would only keep the stored copy of the user's own item.
 *
 * Any doubt (an unsafe name, an entry spelt twice, the limits exceeded, a read error) answers
 * null, so the caller falls back to the full import, which reports the problem.
 */
export async function compareArchiveToFolder(
  zipPath: string,
  dir: string,
  limits: ImportLimits,
  ignore: (relativePath: string) => boolean = () => false,
  kept: KeptVideos = NO_VIDEOS,
  storyboards = false,
): Promise<MissingFile[] | null> {
  let handle: FileHandle | undefined;
  try {
    handle = await open(zipPath, 'r');
    const entries = await extractedEntries(handle, limits, kept);
    if (entries === null) return null;
    const archived = unwrapped(entries, kept);
    const stored = await folderFiles(dir, ignore);
    // Nothing may be in the folder that the archive does not hold.
    if (![...stored].every((name) => archived.has(name))) return null;
    const missing: MissingFile[] = [];
    const present: { file: string; entry: yauzl.Entry }[] = [];
    for (const [name, { entry, archivePath, video }] of archived) {
      if (stored.has(name)) present.push({ file: path.join(dir, ...name.split('/')), entry });
      else if (video) missing.push({ archivePath, folderPath: name, kind: 'video' });
      else if (storyboards && isStoryboardFileName(name)) {
        missing.push({ archivePath, folderPath: name, kind: 'storyboard' });
      } else return null;
    }
    const same = await everyInParallel(present, async ({ file, entry }) => {
      const data = await readFile(file);
      return data.length === entry.uncompressedSize && crc32(data) === entry.crc32;
    });
    return same ? missing : null;
  } catch {
    return null;
  } finally {
    await handle?.close();
  }
}
