import { mkdir } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import type yauzl from 'yauzl';
import { parseBeatmap } from '@ord/core';
import type { Beatmap } from '@ord/core';
import { OrdError } from '../errors.ts';
import {
  decodeEntryName,
  isVideoFileName,
  openEntryStream,
  openZip,
  readEntries,
  safeEntrySegments,
  toExtractError,
} from './extract.ts';
import type { KeptVideos } from './extract.ts';

/** A difficulty file larger than this is not read (real ones are far below a megabyte). */
const MAX_OSU_BYTES = 8 * 1024 * 1024;
/** How much difficulty text one archive may make this read, in all. */
const MAX_TOTAL_OSU_BYTES = 64 * 1024 * 1024;

/** The videos the beatmaps of one archive name, and are in it. */
export interface BeatmapVideos {
  /** "Artist - Title" of the first beatmap with a video; null when there is none. */
  name: string | null;
  /** The archive path of each video file, with its size once extracted, in bytes. */
  files: ReadonlyMap<string, number>;
}

const NONE: BeatmapVideos = { name: null, files: new Map() };

/** What `readEntries` gave: the files of the archive that can be a video or name one. */
interface ArchiveListing {
  /** Video files by their lower-case path: the path as written, and the size. */
  videos: Map<string, { path: string; bytes: number }>;
  /** Difficulty files: the folder they are in and what they say. */
  difficulties: { folder: string[]; text: string }[];
}

/** An entry's name; with `decodeStrings` off (see `openZip`) yauzl gives it as bytes. */
function entryName(entry: yauzl.Entry): string {
  return decodeEntryName(entry.fileName as unknown as Buffer);
}

async function readText(zip: yauzl.ZipFile, entry: yauzl.Entry): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of await openEntryStream(zip, entry)) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

/** The difficulty `text` holds, or null when it cannot be read. */
function tryParse(text: string): Beatmap | null {
  try {
    return parseBeatmap(text);
  } catch {
    return null;
  }
}

async function listArchive(zip: yauzl.ZipFile): Promise<ArchiveListing> {
  const listing: ArchiveListing = { videos: new Map(), difficulties: [] };
  let osuBytes = 0;
  await readEntries(zip, async (entry) => {
    const name = entryName(entry);
    const segments = safeEntrySegments(name);
    const fileName = segments.at(-1);
    if (fileName === undefined || /[/\\]$/.test(name)) return;
    if (isVideoFileName(fileName)) {
      const joined = segments.join('/');
      listing.videos.set(joined.toLowerCase(), { path: joined, bytes: entry.uncompressedSize });
    } else if (path.extname(fileName).toLowerCase() === '.osu') {
      osuBytes += entry.uncompressedSize;
      if (entry.uncompressedSize > MAX_OSU_BYTES || osuBytes > MAX_TOTAL_OSU_BYTES) return;
      listing.difficulties.push({
        folder: segments.slice(0, -1),
        text: await readText(zip, entry),
      });
    }
  });
  return listing;
}

/**
 * The video files of the archive `zipPath` that a beatmap names with its `Video` event, as
 * extraction would keep them, without extracting anything: the zip's directory is read, and
 * the difficulty files in it (a few kilobytes each) to see what they name. A file is looked
 * for next to the difficulty that names it, by its name in any case, as osu! does on Windows.
 *
 * A file that cannot be read as a zip, or one that holds an unsafe name, lists no video: the
 * import itself reports what is wrong with it.
 */
export async function findBeatmapVideos(zipPath: string): Promise<BeatmapVideos> {
  let zip: yauzl.ZipFile;
  try {
    zip = await openZip(zipPath);
  } catch {
    return NONE;
  }
  try {
    const { videos, difficulties } = await listArchive(zip);
    const files = new Map<string, number>();
    let name: string | null = null;
    for (const { folder, text } of difficulties) {
      const beatmap = tryParse(text);
      if (beatmap === null) continue;
      const filename = beatmap.events.video?.filename;
      if (filename === undefined) continue;
      const found = videos.get([...folder, filename].join('/').toLowerCase());
      if (found === undefined) continue;
      files.set(found.path, found.bytes);
      name ??= `${beatmap.metadata.artist} - ${beatmap.metadata.title}`;
    }
    return files.size === 0 ? NONE : { name, files };
  } catch {
    return NONE;
  } finally {
    zip.close();
  }
}

/**
 * Writes the archive's entries named in `wanted` (archive path -> the file to write, whose
 * folder is made) and nothing else. The caller picks files where a failure may leave a
 * half-written one behind.
 */
export async function extractVideos(
  zipPath: string,
  wanted: ReadonlyMap<string, string>,
  maxBytes: number,
): Promise<void> {
  let zip: yauzl.ZipFile;
  try {
    zip = await openZip(zipPath);
  } catch (error) {
    throw toExtractError(error);
  }
  let total = 0;
  try {
    await readEntries(zip, async (entry) => {
      const target = wanted.get(safeEntrySegments(entryName(entry)).join('/'));
      if (target === undefined) return;
      total += entry.uncompressedSize;
      if (total > maxBytes) {
        throw new OrdError(
          'ARCHIVE_TOO_LARGE',
          `The extracted files would exceed ${maxBytes} bytes.`,
        );
      }
      await mkdir(path.dirname(target), { recursive: true });
      await pipeline(await openEntryStream(zip, entry), createWriteStream(target));
    });
  } catch (error) {
    throw toExtractError(error);
  } finally {
    zip.close();
  }
}

/** The set of archive paths of `videos`, for extraction to keep. */
export function keptVideos(videos: BeatmapVideos): KeptVideos {
  return new Set(videos.files.keys());
}
