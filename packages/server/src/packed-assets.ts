/**
 * Reading one file of the asset folder out of a zip archive that takes it along (a style
 * layout preset, a project). The file is only believed after it passed everything: it is the size the
 * archive lists, its content has the hash its name says and the leading bytes of its kind, and
 * a picture, video or sound passes the check the files the user adds pass (`checkImage`: its
 * structure and the picture limits; `checkVideoFile`: its container and the video limits;
 * `checkAudioFile`: its container and the sound limits). A video or sound is checked in a file
 * (the place it is written to, or one of its own that is removed after), read a part at a time;
 * a picture in memory.
 */

import { open } from 'node:fs/promises';
import {
  AUDIO_LIMITS,
  AUDIO_TYPES,
  IMAGE_LIMITS,
  VIDEO_LIMITS,
  VIDEO_TYPES,
  assetEntryHash,
  assetEntryName,
  assetTypeOfBytes,
  shownName,
} from '@ord/core';
import type { LayoutPresetAsset } from '@ord/core';
import type yauzl from 'yauzl';
import { checkAudioFile } from './assets/audio-check.ts';
import { checkImage } from './assets/image-check.ts';
import { checkVideoFile } from './assets/video-check.ts';
import { OrdError } from './errors.ts';
import { scratchFile, streamEntry } from './zip.ts';
import type { Refuse, Streamed } from './zip.ts';

export interface PackedAssetRead {
  zip: yauzl.ZipFile;
  /** The archive's entry of the file (`assets/<sha256>.<ext>`). */
  entry: yauzl.Entry;
  asset: LayoutPresetAsset;
  /** Where to write the file (one that does not exist yet); null to only check it. */
  place: string | null;
  /** The most bytes one file may have in this kind of archive. */
  maxBytes: number;
  /** The prefix of the temporary folder a video or sound is checked in when it is not written. */
  scratchPrefix: string;
  refused: Refuse;
}

/** Reads and checks the packed file; its size in bytes. Refuses the archive on any problem. */
export async function readPackedAsset(read: PackedAssetRead): Promise<number> {
  const { zip, entry, asset, refused } = read;
  const audio = (AUDIO_TYPES as readonly string[]).includes(asset.type);
  const video = audio || (VIDEO_TYPES as readonly string[]).includes(asset.type);
  const scratch = video && read.place === null ? await scratchFile(read.scratchPrefix) : null;
  const written = read.place ?? scratch?.file ?? null;
  try {
    const sink = written === null ? null : await open(written, 'wx');
    const kept: Buffer[] | null = video ? null : [];
    const limit = audio ? AUDIO_LIMITS.bytes : video ? VIDEO_LIMITS.bytes : IMAGE_LIMITS.bytes;
    let streamed: Streamed;
    try {
      streamed = await streamEntry(
        zip,
        entry,
        Math.min(read.maxBytes, asset.bytes, limit),
        sink,
        kept,
        refused,
      );
    } finally {
      await sink?.close();
    }
    const shown = shownName(asset.name);
    if (streamed.length !== asset.bytes) throw refused(`the file ${shown} is not the size listed`);
    if (streamed.sha256 !== assetEntryHash(assetEntryName(asset))) {
      throw refused(`the file ${shown} is not the file its name says`);
    }
    if (assetTypeOfBytes(streamed.head) !== asset.type) {
      throw refused(`the file ${shown} is not a ${asset.type} file`);
    }
    try {
      if (audio) checkAudioFile(written!);
      else if (video) checkVideoFile(written!);
      else await checkImage(Buffer.concat(kept!, streamed.length));
    } catch (error) {
      if (!(error instanceof OrdError)) throw error;
      throw refused(`the file ${shown} cannot be used (${error.message.replace(/\.$/, '')})`);
    }
    return streamed.length;
  } finally {
    await scratch?.remove();
  }
}
