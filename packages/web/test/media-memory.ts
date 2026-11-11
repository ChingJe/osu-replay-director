/** Media files in memory for the tests of the readers of the page: an index made by core's builder, and the bytes it describes, served as ranges. */

import { buildMediaIndex } from '@ord/core';
import { MediaFile } from '../src/render/media/media-file.ts';
import type { FileReader, MediaSource } from '../src/render/media/media-file.ts';

/** The key every test file has. */
export const TEST_KEY = 'f'.repeat(64);

function joined(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** Serves `bytes` by range; counts the bytes served. */
function reader(bytes: Uint8Array, served: { bytes: number }): FileReader {
  return async (at, count) => {
    const part = bytes.slice(at, at + count);
    served.bytes += part.length;
    return part;
  };
}

/** A source of the index `index` and the bytes `media`; `served` counts what the media was asked for. */
export function memorySource(
  index: Uint8Array,
  media: Uint8Array,
  served = { bytes: 0 },
): MediaSource {
  return {
    index: () => reader(index, { bytes: 0 }),
    bytes: () => reader(media, served),
  };
}

/** The file `media` (a container the readers take) as a window opens it, its index made on the way. */
export async function openMemoryFile(media: Uint8Array, served = { bytes: 0 }): Promise<MediaFile> {
  const parts = buildMediaIndex(
    { length: media.length, read: (at, count) => media.subarray(at, at + count) },
    TEST_KEY,
  );
  const file = await MediaFile.open(TEST_KEY, memorySource(joined(parts), media, served));
  if (file === null) throw new Error('The file did not open.');
  return file;
}

/** A file opened from an index written by hand and the bytes it describes. */
export async function openWritten(
  parts: readonly Uint8Array[],
  media: Uint8Array,
): Promise<MediaFile> {
  const file = await MediaFile.open(TEST_KEY, memorySource(joined(parts), media));
  if (file === null) throw new Error('The file did not open.');
  return file;
}
