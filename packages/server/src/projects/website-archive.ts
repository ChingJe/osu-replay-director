/** The website data a project keeps and its pictures, as a `.ordproject` file takes them along. */

import { writeFile } from 'node:fs/promises';
import { PROJECT_ARCHIVE_LIMITS, readKeptWebsite, statedSize, websiteEntryName } from '@ord/core';
import type { ArchivedPicture, KeptWebsite, ProjectExportPlan } from '@ord/core';
import type yauzl from 'yauzl';
import { checkImage } from '../assets/image-check.ts';
import { OrdError } from '../errors.ts';
import { streamEntry } from '../fs/zip.ts';
import type { Refuse } from '../fs/zip.ts';
import type { WebsitePictures } from './website-pictures.ts';

/** A website picture and where its bytes are. */
export type PictureFile = ArchivedPicture & { file: string };

/** `project` as a file to share has it without the website data it keeps. */
export function withoutWebsiteData(project: unknown): unknown {
  if (typeof project !== 'object' || project === null) return project;
  const { website: _, ...rest } = project as Record<string, unknown>;
  return rest;
}

/** The website data `project` keeps; null when it keeps none that can be read. */
export function websiteDataOf(project: unknown): KeptWebsite | null {
  if (typeof project !== 'object' || project === null) return null;
  const { website } = project as Record<string, unknown>;
  return website === undefined ? null : readKeptWebsite(website);
}

/** Whether `project` keeps website data that cannot be read. */
export function hasUnreadableWebsiteData(project: unknown): boolean {
  if (typeof project !== 'object' || project === null) return false;
  const { website } = project as Record<string, unknown>;
  return website !== undefined && readKeptWebsite(website) === null;
}

/** The hashes of the pictures `kept` names, each once. */
function pictureHashes(kept: KeptWebsite): Set<string> {
  return new Set([...kept.avatars, ...kept.pictures].map((picture) => picture.sha256));
}

/** Those of `pictures` the website data of `project` names. */
export function namedPictures(project: unknown, pictures: readonly PictureFile[]): PictureFile[] {
  const kept = websiteDataOf(project);
  if (kept === null) return [];
  const named = pictureHashes(kept);
  return pictures.filter((picture) => named.has(picture.sha256));
}

/** The size in pixels of a picture, as its header states it; 0 when it cannot be read. */
function pixelsOf(bytes: Uint8Array): number {
  const size = statedSize(bytes);
  return size === null ? 0 : size.width * size.height;
}

/**
 * The pictures of `kept` the library still has whole, their sizes in pixels added up, and how many
 * of them it has not.
 */
export async function keptPictureFiles(
  kept: KeptWebsite,
  pictures: Pick<WebsitePictures, 'bytes'>,
): Promise<{ found: PictureFile[]; pixels: number; lost: number }> {
  const found: PictureFile[] = [];
  let pixels = 0;
  let lost = 0;
  for (const sha256 of pictureHashes(kept)) {
    const picture = await pictures.bytes(sha256);
    if (picture === null) lost++;
    else {
      const { type, file, bytes } = picture;
      pixels += pixelsOf(bytes);
      found.push({ sha256, type, bytes: bytes.length, file });
    }
  }
  return { found, pixels, lost };
}

export function picturesSize(pictures: readonly ArchivedPicture[]): number {
  return pictures.reduce((sum, picture) => sum + picture.bytes, 0);
}

/** What an export can tell of the data `kept`. */
export async function websitePlan(
  kept: KeptWebsite,
  pictures: Pick<WebsitePictures, 'bytes'>,
): Promise<NonNullable<ProjectExportPlan['website']>> {
  const { found, pixels } = await keptPictureFiles(kept, pictures);
  const pictureBytes = picturesSize(found);
  const players = [kept, ...(kept.others ?? [])].flatMap((of) => [of.player, of.topPlays]);
  const had = [kept.beatmap, ...players, ...kept.boards].flatMap((part) =>
    part === undefined ? [] : [part.fetchedAt],
  );
  return {
    fetchedAt: had.length === 0 ? null : Math.min(...had),
    bytes: Buffer.byteLength(JSON.stringify(kept)) + pictureBytes,
    pictureBytes,
    picturePixels: pixels,
  };
}

/**
 * Reads the website pictures `listed` that the archive has into the new files `place` gives (null:
 * only checks them). One with other bytes than its hash names is left out; one that is otherwise
 * not what the list says, or more pixels in all than a file may hold, refuses the archive.
 */
export async function readWebsitePictures(
  zip: yauzl.ZipFile,
  byName: ReadonlyMap<string, yauzl.Entry>,
  listed: readonly ArchivedPicture[],
  place: (picture: ArchivedPicture) => string | null,
  refused: Refuse,
): Promise<void> {
  const { websitePictureBytes, websitePixels } = PROJECT_ARCHIVE_LIMITS;
  let pixels = 0;
  for (const picture of listed) {
    const entry = byName.get(websiteEntryName(picture));
    if (entry === undefined) continue;
    const chunks: Buffer[] = [];
    const streamed = await streamEntry(zip, entry, websitePictureBytes, null, chunks, refused);
    if (streamed.sha256 !== picture.sha256) continue;
    if (streamed.length !== picture.bytes) {
      throw refused('a website picture is not the size listed');
    }
    const bytes = Buffer.concat(chunks, streamed.length);
    pixels += pixelsOf(bytes);
    if (pixels > websitePixels) {
      throw refused('its website pictures have more pixels than they may');
    }
    try {
      if ((await checkImage(bytes)).type !== picture.type) {
        throw new OrdError('UNSUPPORTED_TYPE', `It is not a ${picture.type} file.`);
      }
    } catch (error) {
      if (!(error instanceof OrdError)) throw error;
      throw refused(`a website picture cannot be used (${error.message.replace(/\.$/, '')})`);
    }
    const target = place(picture);
    if (target !== null) await writeFile(target, bytes, { flag: 'wx' });
  }
}
