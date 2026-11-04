/**
 * Reading and writing `.ordprofile` files (zip archives of `profile.json` and the files a profile
 * packs, see core's `profile/archive.ts`).
 *
 * A file to read comes from anyone, so it is read strictly: the directory is checked before
 * anything is unpacked (only `profile.json` and `assets/<sha256>.<ext>`, plain files, no name
 * twice, sizes and compression ratios within the limits), every entry is unpacked counting the
 * bytes it actually gives (an entry that gives more or fewer than its header claims fails),
 * `profile.json` is migrated and checked as a whole, and each packed file must be one the profile
 * lists, of the size listed, with the hash its name gives and the leading bytes of its kind; a
 * picture, video or sound must also pass the check the files the user adds pass (`checkImage`:
 * its structure and the picture limits, 20 MB at most; `checkVideoFile`: its container and the
 * video limits, 300 MB at most; `checkAudioFile`: its container and the sound limits, 200 MB at
 * most). Any problem refuses the whole file. Packed files are streamed (only a picture is held
 * in memory, to be checked; a video or sound is checked in the file it is written to, or in a
 * temporary file of its own when it is only checked): they are only checked, or written to
 * the places a reader gives (temporary files the importer renames into place once the
 * whole file passed).
 *
 * Writing streams the archive (`profile.json` deflated, the packed files, which are compressed
 * already, stored, with their size and checksum after their data) to a temporary file beside the
 * target, which then takes the target's place at once. Entries have fixed times, so that the same
 * profile always gives the same bytes.
 */

import { createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import {
  AUDIO_LIMITS,
  AUDIO_TYPES,
  IMAGE_LIMITS,
  MAX_ASSETS,
  PROFILE_JSON_NAME,
  PROFILE_LIMITS,
  VIDEO_LIMITS,
  VIDEO_TYPES,
  archiveAssetsProblem,
  archiveProblem,
  assetEntryHash,
  assetEntryName,
  assetTypeOfBytes,
  readProfileJson,
  shownName,
} from '@ord/core';
import type { ArchiveEntry, Profile, ProfileAsset } from '@ord/core';
import type yauzl from 'yauzl';
import { checkAudioFile } from '../assets/audio-check.ts';
import { checkImage } from '../assets/image-check.ts';
import { checkVideoFile } from '../assets/video-check.ts';
import { OrdError } from '../errors.ts';
import {
  ZipStream,
  entryKind,
  existingFile,
  listEntries,
  openZip,
  scratchFile,
  streamEntry,
  utf8Strict,
} from '../zip.ts';
import type { Streamed } from '../zip.ts';

/**
 * Where a reader wants each packed file of `profile` (read and checked by then) written as it is
 * read (a file it names, which must not exist yet); null to only check it.
 */
export type AssetTarget = (asset: ProfileAsset, profile: Profile) => string | null;

const MISSING = 'That style profile file was not found.';

/** Why a file is refused; the message names no path. */
function refused(problem: string, cause?: unknown): OrdError {
  return new OrdError('INVALID_ARCHIVE', `This is not a usable style profile: ${problem}.`, cause);
}

/**
 * Reads and checks the `.ordprofile` file `file`: NOT_FOUND when there is no such file,
 * INVALID_ARCHIVE when it is not a valid profile. Each packed file is written where `target`
 * says, if anywhere; on a failure, the files written are the caller's to remove.
 */
export async function readProfileArchive(file: string, target?: AssetTarget): Promise<Profile> {
  await existingFile(file, MISSING);
  let zip: yauzl.ZipFile;
  try {
    zip = await openZip(file);
  } catch (error) {
    throw refused('it is not a zip archive', error);
  }
  try {
    const raw = await listEntries(zip, 1 + MAX_ASSETS, refused);
    const byName = new Map<string, yauzl.Entry>();
    const entries: ArchiveEntry[] = [];
    for (const entry of raw) {
      if (entry.isEncrypted()) throw refused('a file in it is encrypted');
      let name: string;
      try {
        name = utf8Strict.decode(entry.fileName as unknown as Buffer);
      } catch {
        throw refused('a file in it has a name that is not UTF-8');
      }
      entries.push({
        name,
        kind: entryKind(name, entry.externalFileAttributes),
        size: entry.uncompressedSize,
        packedSize: entry.compressedSize,
      });
      byName.set(name, entry);
    }
    const problem = archiveProblem(entries);
    if (problem !== null) throw refused(problem);
    const chunks: Buffer[] = [];
    const json = await streamEntry(
      zip,
      byName.get(PROFILE_JSON_NAME)!,
      PROFILE_LIMITS.jsonBytes,
      null,
      chunks,
      refused,
    );
    let text: string;
    try {
      text = utf8Strict.decode(Buffer.concat(chunks, json.length));
    } catch {
      throw refused(`${PROFILE_JSON_NAME} is not UTF-8 text`);
    }
    const read = readProfileJson(text);
    if ('error' in read) throw refused(shownName(read.error.replace(/\.$/, '')));
    const { profile } = read;
    const mismatch = archiveAssetsProblem(profile, entries);
    if (mismatch !== null) throw refused(mismatch);
    let total = json.length;
    // A file the profile only names is not in the archive.
    for (const asset of profile.assets.filter((listed) => listed.packed)) {
      const name = assetEntryName(asset);
      const audio = (AUDIO_TYPES as readonly string[]).includes(asset.type);
      const video = audio || (VIDEO_TYPES as readonly string[]).includes(asset.type);
      // A video or sound is checked in a file (the place it is written to, or one of its own that
      // is removed after), read a part at a time; a picture in memory.
      const place = target?.(asset, profile) ?? null;
      const scratch = video && place === null ? await scratchFile('ord-profile-') : null;
      const written = place ?? scratch?.file ?? null;
      try {
        const sink = written === null ? null : await open(written, 'wx');
        const kept: Buffer[] | null = video ? null : [];
        const limit = audio ? AUDIO_LIMITS.bytes : video ? VIDEO_LIMITS.bytes : IMAGE_LIMITS.bytes;
        let streamed: Streamed;
        try {
          streamed = await streamEntry(
            zip,
            byName.get(name)!,
            Math.min(PROFILE_LIMITS.assetBytes, asset.bytes, limit),
            sink,
            kept,
            refused,
          );
        } finally {
          await sink?.close();
        }
        const shown = shownName(asset.name);
        total += streamed.length;
        if (total > PROFILE_LIMITS.totalBytes) {
          throw refused('its files are larger than they may be');
        }
        if (streamed.length !== asset.bytes) {
          throw refused(`the file ${shown} is not the size listed`);
        }
        if (streamed.sha256 !== assetEntryHash(name)) {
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
      } finally {
        await scratch?.remove();
      }
    }
    return profile;
  } catch (error) {
    if (error instanceof OrdError) throw error;
    throw refused('it is damaged', error);
  } finally {
    zip.close();
  }
}

/** The SHA-256 of the whole file `file`, streamed; NOT_FOUND when there is no such file. */
export async function fileSha256(file: string): Promise<string> {
  await existingFile(file, MISSING);
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file) as AsyncIterable<Buffer>) hash.update(chunk);
  return hash.digest('hex');
}

/**
 * Writes `profile` and the files it packs (`source` names each one's file) as the `.ordprofile`
 * file `file`: streamed to a temporary file beside it, which then takes its place; nothing is left
 * behind on a failure. NOT_FOUND when a file it packs is missing.
 */
export async function writeProfileArchive(
  file: string,
  profile: Readonly<Profile>,
  source: (asset: ProfileAsset) => string,
): Promise<void> {
  const target = path.resolve(file);
  const temporary = `${target}.ord-tmp-${randomBytes(6).toString('hex')}`;
  const handle = await open(temporary, 'wx');
  try {
    const zip = new ZipStream(handle);
    await zip.addDeflated(
      PROFILE_JSON_NAME,
      Buffer.from(`${JSON.stringify(profile, null, 2)}\n`, 'utf-8'),
    );
    for (const asset of profile.assets.filter((listed) => listed.packed)) {
      try {
        await zip.addStoredFile(assetEntryName(asset), source(asset));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        throw new OrdError(
          'NOT_FOUND',
          `The file ${shownName(asset.name)} is not in the library.`,
          error,
        );
      }
    }
    await zip.finish();
    await handle.close();
    await rename(temporary, target);
  } catch (error) {
    await handle.close().catch(() => {});
    await rm(temporary, { force: true });
    throw error;
  }
}
