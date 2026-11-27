/**
 * Reading and writing `.ordlayout` files (zip archives of `layout-preset.json` and the files a layout preset
 * packs, see core's `layout-presets/archive.ts`).
 *
 * A file to read comes from anyone, so it is read strictly: the directory is checked before
 * anything is unpacked (only `layout-preset.json` and `assets/<sha256>.<ext>`, plain files, no name
 * twice, sizes and compression ratios within the limits), every entry is unpacked counting the
 * bytes it actually gives (an entry that gives more or fewer than its header claims fails),
 * `layout-preset.json` is checked as a whole, and each packed file must be one the layout preset
 * lists, of the size listed, with the hash its name gives and the leading bytes of its kind; a
 * picture, video or sound must also pass the check the files the user adds pass (`checkImage`:
 * its structure and the picture limits, 20 MB at most; `checkMediaFile`: its container and
 * tracks, which must be read as they are; `checkAudioFile`: its container and the sound limit).
 * Any problem refuses the whole file. Packed files are streamed (only a picture is held
 * in memory, to be checked; a video or sound is checked in the file it is written to, or in a
 * temporary file of its own when it is only checked): they are only checked, or written to
 * the places a reader gives (temporary files the importer renames into place once the
 * whole file passed).
 *
 * Writing streams the archive (`layout-preset.json` deflated, the packed files, which are compressed
 * already, stored, with their size and checksum after their data) to a temporary file beside the
 * target, which then takes the target's place at once. Entries have fixed times, so that the same
 * layout preset always gives the same bytes.
 */

import { randomBytes } from 'node:crypto';
import { open, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import {
  MAX_ASSETS,
  LAYOUT_PRESET_JSON_NAME,
  LAYOUT_PRESET_LIMITS,
  archiveAssetsProblem,
  archiveProblem,
  assetEntryName,
  readLayoutPresetJson,
  stylePackEntryName,
  shownName,
} from '@ord/core';
import type {
  ArchiveEntry,
  LayoutPreset,
  LayoutPresetAsset,
  LayoutPresetStylePack,
} from '@ord/core';
import type yauzl from 'yauzl';
import { OrdError } from '../errors.ts';
import { hashFile } from '../fs/file-hash.ts';
import { readPackedAsset } from '../assets/packed-assets.ts';
import { inProcessChecks } from '../assets/media-check.ts';
import type { MediaChecks } from '../assets/media-check.ts';
import {
  ZipStream,
  entryKind,
  existingFile,
  listEntries,
  openZip,
  streamEntry,
  utf8Strict,
} from '../fs/zip.ts';

/**
 * Where a reader wants each packed file of `layoutPreset` (read and checked by then) written as it is
 * read (a file it names, which must not exist yet); null to only check it.
 */
export type AssetTarget = (asset: LayoutPresetAsset, layoutPreset: LayoutPreset) => string | null;

/**
 * Where a reader wants each style pack file of the layout preset (checked to be the file its hash
 * names) written as it is read (a file that must not exist yet); null to only check it.
 */
export type StylePackTarget = (pack: LayoutPresetStylePack) => string | null;

const MISSING = 'That layout preset file was not found.';

/** Why a file is refused; the message names no path. */
function refused(problem: string, cause?: unknown): OrdError {
  return new OrdError('INVALID_ARCHIVE', `This is not a usable layout preset: ${problem}.`, cause);
}

/**
 * Reads and checks the `.ordlayout` file `file`: NOT_FOUND when there is no such file,
 * INVALID_ARCHIVE when it is not a valid layout preset. Each packed file is written where `target`
 * says, if anywhere; on a failure, the files written are the caller's to remove.
 */
export async function readLayoutPresetArchive(
  file: string,
  target?: AssetTarget,
  media: MediaChecks = inProcessChecks,
  styleTarget?: StylePackTarget,
): Promise<LayoutPreset> {
  await existingFile(file, MISSING);
  let zip: yauzl.ZipFile;
  try {
    zip = await openZip(file);
  } catch (error) {
    throw refused('it is not a zip archive', error);
  }
  try {
    const raw = await listEntries(zip, 1 + MAX_ASSETS + LAYOUT_PRESET_LIMITS.stylePacks, refused);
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
      byName.get(LAYOUT_PRESET_JSON_NAME)!,
      LAYOUT_PRESET_LIMITS.jsonBytes,
      null,
      chunks,
      refused,
    );
    let text: string;
    try {
      text = utf8Strict.decode(Buffer.concat(chunks, json.length));
    } catch {
      throw refused(`${LAYOUT_PRESET_JSON_NAME} is not UTF-8 text`);
    }
    const read = readLayoutPresetJson(text);
    if ('error' in read) throw refused(shownName(read.error.replace(/\.$/, '')));
    const { layoutPreset } = read;
    const mismatch = archiveAssetsProblem(layoutPreset, entries);
    if (mismatch !== null) throw refused(mismatch);
    let total = json.length;
    // A file the layout preset only names is not in the archive.
    for (const asset of layoutPreset.assets.filter((listed) => listed.packed)) {
      total += await readPackedAsset({
        zip,
        entry: byName.get(assetEntryName(asset))!,
        asset,
        place: target?.(asset, layoutPreset) ?? null,
        maxBytes: LAYOUT_PRESET_LIMITS.assetBytes,
        scratchPrefix: 'ord-layout-preset-',
        refused,
        media,
      });
      if (total > LAYOUT_PRESET_LIMITS.totalBytes)
        throw refused('its files are larger than they may be');
    }
    for (const pack of layoutPreset.stylePacks) {
      total += await readStylePackFile(
        zip,
        byName.get(stylePackEntryName(pack.sha256))!,
        pack,
        styleTarget,
      );
      if (total > LAYOUT_PRESET_LIMITS.totalBytes)
        throw refused('its files are larger than they may be');
    }
    return layoutPreset;
  } catch (error) {
    if (error instanceof OrdError) throw error;
    throw refused('it is damaged', error);
  } finally {
    zip.close();
  }
}

/** Streams a style pack's file out of the archive, checking it is the file its hash names. */
async function readStylePackFile(
  zip: yauzl.ZipFile,
  entry: yauzl.Entry,
  pack: LayoutPresetStylePack,
  styleTarget: StylePackTarget | undefined,
): Promise<number> {
  const place = styleTarget?.(pack) ?? null;
  const sink = place === null ? null : await open(place, 'wx');
  try {
    const streamed = await streamEntry(
      zip,
      entry,
      LAYOUT_PRESET_LIMITS.stylePackBytes,
      sink,
      null,
      refused,
    );
    if (streamed.sha256 !== pack.sha256) {
      throw refused(`the style pack ${shownName(pack.id)} is not the file its hash says`);
    }
    return streamed.length;
  } finally {
    await sink?.close();
  }
}

/** The SHA-256 of the whole file `file`, streamed; NOT_FOUND when there is no such file. */
export async function fileSha256(file: string): Promise<string> {
  await existingFile(file, MISSING);
  return (await hashFile(file)).sha256;
}

/**
 * Writes `layoutPreset` and the files it packs (`source` names each one's file) as the `.ordlayout`
 * file `file`: streamed to a temporary file beside it, which then takes its place; nothing is left
 * behind on a failure. NOT_FOUND when a file it packs is missing.
 */
export async function writeLayoutPresetArchive(
  file: string,
  layoutPreset: Readonly<LayoutPreset>,
  source: (asset: LayoutPresetAsset) => string,
  styleSource: (pack: LayoutPresetStylePack) => string = (pack) => {
    throw new OrdError('NOT_FOUND', `The style pack ${shownName(pack.id)} is not at hand.`);
  },
): Promise<void> {
  const target = path.resolve(file);
  const temporary = `${target}.ord-tmp-${randomBytes(6).toString('hex')}`;
  const handle = await open(temporary, 'wx');
  try {
    const zip = new ZipStream(handle);
    await zip.addDeflated(
      LAYOUT_PRESET_JSON_NAME,
      Buffer.from(`${JSON.stringify(layoutPreset, null, 2)}\n`, 'utf-8'),
    );
    for (const asset of layoutPreset.assets.filter((listed) => listed.packed)) {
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
    for (const pack of layoutPreset.stylePacks) {
      try {
        await zip.addStoredFile(stylePackEntryName(pack.sha256), styleSource(pack));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        throw new OrdError(
          'NOT_FOUND',
          `The style pack ${shownName(pack.id)} is no longer installed.`,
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
