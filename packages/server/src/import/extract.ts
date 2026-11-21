import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import yauzl from 'yauzl';
import { OrdError } from '../errors.ts';
import { MAX_COMPRESSION_RATIO, isSafeSegment } from '@ord/core';
import { listEntries } from '../fs/zip.ts';
import type { ImportLimits } from '../model/limits.ts';

/**
 * What the files written so far may unpack to, relative to their packed size, is only checked
 * once they add up to this much. Below it nothing can do harm within the limits of an archive,
 * and a short silent sound or an empty storyboard legitimately compresses a hundredfold.
 */
const RATIO_CHECK_FROM_BYTES = 64 * 1024 * 1024;

/** The most entries a directory may list, skipped ones included (a zip holds 65,535 without zip64). */
const MAX_ARCHIVE_ENTRIES = 200_000;

/** Files that are never needed for playback and are left out of the extracted data. */
const SKIPPED_EXTENSIONS: ReadonlySet<string> = new Set([
  // Editor and client leftovers
  '.psd',
  '.db',
  // osu!lazer metadata; also keeps an archive from planting the library's own meta.json
  '.json',
  // Storyboards
  '.osb',
]);

/**
 * Videos are left out too (they are large), except those a caller keeps: see {@link KeptVideos}.
 */
const VIDEO_EXTENSIONS: ReadonlySet<string> = new Set([
  '.mp4',
  '.m4v',
  '.avi',
  '.flv',
  '.mkv',
  '.mov',
  '.wmv',
  '.webm',
  '.mpg',
  '.mpeg',
  '.ogv',
  '.3gp',
]);

/** Whether a file with this name is a video, which extraction leaves out unless it is kept. */
export function isVideoFileName(fileName: string): boolean {
  return VIDEO_EXTENSIONS.has(path.extname(fileName).toLowerCase());
}

/**
 * The videos extraction keeps: the archive paths (as {@link extractedSegments} spells them,
 * joined with `/`) of the files that beatmaps of the archive name as their video.
 */
export type KeptVideos = ReadonlySet<string>;

/** No video is kept. */
export const NO_VIDEOS: KeptVideos = new Set();

export interface ExtractResult {
  fileCount: number;
  totalBytes: number;
}

/**
 * Validates an archive entry name and returns its path segments (empty and
 * `.` segments dropped). Throws `UNSAFE_PATH` for anything absolute or able
 * to escape the destination, and for any segment that is not a portable file
 * name (see `isSafeSegment`): Windows-forbidden characters, `name:stream`,
 * trailing dots or spaces, device names such as `CON` or `nul.txt`.
 *
 * Such names are rejected rather than renamed: beatmaps and skins refer to
 * their files by name, so a renamed file would silently go missing, and the
 * same archive would import differently on different platforms. Archives
 * made on Windows, where nearly all osu! content comes from, cannot contain
 * them in the first place.
 *
 * The messages do not repeat the entry name, which may itself be an absolute path.
 */
export function safeEntrySegments(entryName: string): string[] {
  const normalized = entryName.replaceAll('\\', '/');
  if (normalized.includes('\0') || normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) {
    throw new OrdError('UNSAFE_PATH', 'The archive contains a file with an absolute path.');
  }
  const segments = normalized.split('/').filter((segment) => segment !== '' && segment !== '.');
  if (segments.includes('..')) {
    throw new OrdError(
      'UNSAFE_PATH',
      'The archive contains a file that points outside of it ("..").',
    );
  }
  if (!segments.every(isSafeSegment)) {
    throw new OrdError(
      'UNSAFE_PATH',
      'The archive contains a file name that is not valid on every platform.',
    );
  }
  return segments;
}

/**
 * File system error codes that an archive's own content can provoke while it
 * is being written out: an entry that is both a file and a directory, or a
 * name longer than a path segment may be.
 */
const ARCHIVE_FAULT_CODES: ReadonlySet<string> = new Set([
  'EEXIST',
  'ENOTDIR',
  'EISDIR',
  'ENAMETOOLONG',
]);

/**
 * Turns a failure during extraction into an {@link OrdError}. The messages are
 * deliberately generic (file system errors carry absolute paths); the original
 * error travels along as `cause` for the log.
 *
 * Only failures caused by the archive are reported as a broken archive. Other
 * file system errors (disk full, no permission, ...) are a problem of this
 * machine and are reported as `INTERNAL`, so the user is not told to blame a
 * perfectly good file.
 */
export function toExtractError(err: unknown): OrdError {
  if (err instanceof OrdError) return err;
  const errno = (err as NodeJS.ErrnoException | null)?.code;
  const isFileSystemError =
    typeof errno === 'string' && typeof (err as NodeJS.ErrnoException).syscall === 'string';
  if (isFileSystemError && !ARCHIVE_FAULT_CODES.has(errno)) {
    return new OrdError(
      'INTERNAL',
      'The archive could not be extracted because of a file system error.',
      err,
    );
  }
  return new OrdError('INVALID_ARCHIVE', 'The archive is corrupt or cannot be extracted.', err);
}

const utf8Strict = new TextDecoder('utf-8', { fatal: true });

/**
 * Decodes a raw entry name. Names are UTF-8 in practice (flagged or not);
 * anything that is not valid UTF-8 is read as Latin-1 so it still maps to a
 * deterministic, harmless name.
 */
export function decodeEntryName(raw: Buffer): string {
  try {
    return utf8Strict.decode(raw);
  } catch {
    return raw.toString('latin1');
  }
}

export function openZip(zipPath: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(
      zipPath,
      {
        lazyEntries: true,
        autoClose: false,
        // Raw names: yauzl's own name validation is skipped and every name goes
        // through safeEntrySegments() instead, which yields a definite error code.
        decodeStrings: false,
        // Fail an entry whose data is longer or shorter than its declared size.
        // The size limit below relies on this.
        validateEntrySizes: true,
      },
      (err, zip) => {
        if (err) reject(err);
        else resolve(zip);
      },
    );
  });
}

export function openEntryStream(
  zip: yauzl.ZipFile,
  entry: yauzl.Entry,
): Promise<NodeJS.ReadableStream> {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (err, stream) => {
      if (err) reject(err);
      else resolve(stream);
    });
  });
}

/**
 * The path segments an entry is extracted to, or null for an entry that is not
 * written (a directory entry, a file with a skipped extension, or a video that is not in
 * `kept`). Throws like {@link safeEntrySegments} for an unsafe name.
 */
export function extractedSegments(
  entry: yauzl.Entry,
  kept: KeptVideos = NO_VIDEOS,
): string[] | null {
  // With decodeStrings off, yauzl hands out the name as a Buffer.
  const entryName = decodeEntryName(entry.fileName as unknown as Buffer);
  const segments = safeEntrySegments(entryName);
  // Directory entries carry no data; directories are created on demand.
  if (/[/\\]$/.test(entryName) || segments.length === 0) return null;
  const fileName = segments[segments.length - 1]!;
  const extension = path.extname(fileName).toLowerCase();
  if (SKIPPED_EXTENSIONS.has(extension)) return null;
  if (VIDEO_EXTENSIONS.has(extension) && !kept.has(segments.join('/'))) return null;
  return segments;
}

/** Calls `visit` for every entry of `zip` in turn, waiting for each before reading the next. */
export function readEntries(
  zip: yauzl.ZipFile,
  visit: (entry: yauzl.Entry) => Promise<void>,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    zip.on('error', reject);
    zip.on('end', resolve);
    zip.on('entry', (entry: yauzl.Entry) => {
      visit(entry).then(() => zip.readEntry(), reject);
    });
    zip.readEntry();
  });
}

/**
 * Extracts a zip archive into `destDir` (which must already exist). The
 * archive itself is only read.
 *
 * - Any entry with an absolute path or a `..` segment rejects the whole archive.
 * - Entries with a skipped extension (and the videos not in `kept`) are not written and do
 *   not count towards the limits.
 * - Exceeding the file-count or total-size limit rejects the whole archive, and so does an
 *   archive that unpacks to more than `MAX_COMPRESSION_RATIO` times its packed size (checked
 *   as it is written, once it passes 64 MiB).
 *
 * On rejection the destination may contain partial output; the caller owns
 * `destDir` and is responsible for removing it.
 */
export async function extractArchive(
  zipPath: string,
  destDir: string,
  limits: ImportLimits,
  kept: KeptVideos = NO_VIDEOS,
): Promise<ExtractResult> {
  let zip: yauzl.ZipFile;
  try {
    zip = await openZip(zipPath);
  } catch (err) {
    throw toExtractError(err);
  }

  const root = path.resolve(destDir);
  let fileCount = 0;
  let totalBytes = 0;
  let totalPacked = 0;

  const writeEntry = async (entry: yauzl.Entry): Promise<void> => {
    const segments = extractedSegments(entry, kept);
    if (segments === null) return;

    const target = path.join(root, ...segments);
    if (!target.startsWith(root + path.sep)) {
      throw new OrdError('UNSAFE_PATH', 'The archive contains a file that points outside of it.');
    }

    fileCount += 1;
    if (fileCount > limits.maxExtractedFiles) {
      throw new OrdError(
        'TOO_MANY_FILES',
        `The archive contains more than ${limits.maxExtractedFiles} files.`,
      );
    }
    // The declared size is trustworthy: validateEntrySizes (see openZip) fails
    // the read stream when the actual data is longer or shorter.
    totalBytes += entry.uncompressedSize;
    totalPacked += entry.compressedSize;
    if (
      totalBytes > RATIO_CHECK_FROM_BYTES &&
      totalBytes > MAX_COMPRESSION_RATIO * Math.max(1, totalPacked)
    ) {
      throw new OrdError(
        'ARCHIVE_TOO_LARGE',
        `The archive unpacks to more than ${MAX_COMPRESSION_RATIO} times its size.`,
      );
    }
    if (totalBytes > limits.maxExtractedBytes) {
      throw new OrdError(
        'ARCHIVE_TOO_LARGE',
        `The extracted files would exceed ${limits.maxExtractedBytes} bytes.`,
      );
    }

    await mkdir(path.dirname(target), { recursive: true });
    const source = await openEntryStream(zip, entry);
    await pipeline(source, createWriteStream(target));
  };

  try {
    const entries = await listEntries(
      zip,
      MAX_ARCHIVE_ENTRIES,
      (problem) => new OrdError('INVALID_ARCHIVE', `The archive is not valid: ${problem}.`),
    );
    for (const entry of entries) await writeEntry(entry);
  } catch (err) {
    throw toExtractError(err);
  } finally {
    zip.close();
  }

  return { fileCount, totalBytes };
}
