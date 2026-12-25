// Reading and writing `.ordlayout` files: zip archives of `layout-preset.json` and the files the
// preset packs. A file to read comes from anyone, so any problem refuses the whole file.

import { rename } from 'node:fs/promises';
import path from 'node:path';
import {
  MAX_ASSETS,
  LAYOUT_PRESET_FORMAT,
  LAYOUT_PRESET_FORMAT_VERSION,
  LAYOUT_PRESET_JSON_NAME,
  LAYOUT_PRESET_LIMITS,
  archiveAssetsProblem,
  archiveProblem,
  assetEntryName,
  readLayoutPresetJson,
  stylePackEntryName,
  shownName,
} from '@ord/core';
import type { LayoutPreset, LayoutPresetAsset, LayoutPresetStylePack } from '@ord/core';
import type yauzl from 'yauzl';
import { OrdError } from '../errors.ts';
import { layoutPresetText } from './preset-json.ts';
import { hashFile } from '../fs/file-hash.ts';
import { readPackedAsset } from '../assets/packed-assets.ts';
import { inProcessChecks } from '../assets/media-check.ts';
import type { MediaChecks } from '../assets/media-check.ts';
import { filesystemFailure } from '../fs/failures.ts';
import { temporaryBeside } from '../fs/fitting-name.ts';
import { refuseNewerArchive } from '../fs/newer-archive.ts';
import {
  ZipStream,
  createArchiveFile,
  removeFailedWrite,
  existingFile,
  openArchive,
  readDirectory,
  readEntryBytes,
  streamEntryToFile,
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

const PRESET_ENTRY = {
  name: LAYOUT_PRESET_JSON_NAME,
  limit: LAYOUT_PRESET_LIMITS.jsonBytes,
  format: LAYOUT_PRESET_FORMAT,
  version: LAYOUT_PRESET_FORMAT_VERSION,
  what: 'This layout preset',
};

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
  await existingFile(file, MISSING, 'the layout preset file was not opened');
  const zip = await openArchive(file, refused);
  try {
    const { entries, byName } = await readDirectory(
      zip,
      1 + MAX_ASSETS + LAYOUT_PRESET_LIMITS.stylePacks,
      refused,
    );
    const problem = archiveProblem(entries);
    if (problem !== null) {
      await refuseNewerArchive(zip, byName, PRESET_ENTRY);
      throw refused(problem);
    }
    const json = await readEntryBytes(
      zip,
      byName.get(LAYOUT_PRESET_JSON_NAME)!,
      LAYOUT_PRESET_LIMITS.jsonBytes,
      refused,
    );
    let text: string;
    try {
      text = utf8Strict.decode(json);
    } catch {
      throw refused(`${LAYOUT_PRESET_JSON_NAME} is not UTF-8 text`);
    }
    const read = readLayoutPresetJson(text);
    if ('error' in read && read.newer) throw new OrdError('INVALID_ARCHIVE', read.error);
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
    throw (
      filesystemFailure(error, 'nothing was imported', 'both') ?? refused('it is damaged', error)
    );
  } finally {
    zip.close();
  }
}

async function readStylePackFile(
  zip: yauzl.ZipFile,
  entry: yauzl.Entry,
  pack: LayoutPresetStylePack,
  styleTarget: StylePackTarget | undefined,
): Promise<number> {
  const streamed = await streamEntryToFile(
    zip,
    entry,
    LAYOUT_PRESET_LIMITS.stylePackBytes,
    styleTarget?.(pack) ?? null,
    refused,
  );
  if (streamed.sha256 !== pack.sha256) {
    throw refused(`the style pack ${shownName(pack.id)} is not the file its hash says`);
  }
  return streamed.length;
}

/** The SHA-256 of the whole file `file`, streamed; NOT_FOUND when there is no such file. */
export async function fileSha256(file: string): Promise<string> {
  await existingFile(file, MISSING, 'the layout preset file was not opened');
  return (await hashFile(file)).sha256;
}

/**
 * Writes `layoutPreset` and the files it packs (`source` names each one's file) as `file`, through
 * a temporary file beside it; nothing is left behind on a failure (`warn` reports one that cannot
 * be removed). NOT_FOUND when a file it packs is missing. `comment` (ASCII) is the archive's own.
 */
export async function writeLayoutPresetArchive(
  file: string,
  layoutPreset: Readonly<LayoutPreset>,
  source: (asset: LayoutPresetAsset) => string,
  styleSource: (pack: LayoutPresetStylePack) => string = (pack) => {
    throw new OrdError('NOT_FOUND', `The style pack ${shownName(pack.id)} is not at hand.`);
  },
  warn: (message: string, error?: unknown) => void = () => {},
  comment = '',
): Promise<void> {
  const target = path.resolve(file);
  // Refused before a file is made: the file would not be imported again.
  const text = layoutPresetText(layoutPreset, 'export');
  const temporary = temporaryBeside(target);
  const handle = await createArchiveFile(temporary);
  try {
    const zip = new ZipStream(handle);
    await zip.addDeflated(LAYOUT_PRESET_JSON_NAME, Buffer.from(text, 'utf-8'));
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
    await zip.finish(comment);
    await handle.close();
    await rename(temporary, target);
  } catch (error) {
    await handle.close().catch(() => {});
    await removeFailedWrite(temporary, warn);
    throw filesystemFailure(error, 'the file was not written', 'write') ?? error;
  }
}
