/** The website data a project keeps and its pictures, as a `.ordproject` file takes them along. */

import { writeFile } from 'node:fs/promises';
import { PROJECT_ARCHIVE_LIMITS, readKeptWebsite } from '@ord/core';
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

/** The pictures of `kept` the library still has whole, and how many of them it has not. */
export async function keptPictureFiles(
  kept: KeptWebsite,
  pictures: Pick<WebsitePictures, 'bytes'>,
): Promise<{ found: PictureFile[]; lost: number }> {
  const found: PictureFile[] = [];
  let lost = 0;
  for (const sha256 of pictureHashes(kept)) {
    const picture = await pictures.bytes(sha256);
    if (picture === null) lost++;
    else {
      const { type, file, bytes } = picture;
      found.push({ sha256, type, bytes: bytes.length, file });
    }
  }
  return { found, lost };
}

export function picturesSize(pictures: readonly ArchivedPicture[]): number {
  return pictures.reduce((sum, picture) => sum + picture.bytes, 0);
}

/** What an export can tell of the data `kept`. */
export async function websitePlan(
  kept: KeptWebsite,
  pictures: Pick<WebsitePictures, 'bytes'>,
): Promise<NonNullable<ProjectExportPlan['website']>> {
  const pictureBytes = picturesSize((await keptPictureFiles(kept, pictures)).found);
  const had = [kept.beatmap, kept.player, kept.topPlays, ...kept.boards].flatMap((part) =>
    part === undefined ? [] : [part.fetchedAt],
  );
  return {
    fetchedAt: had.length === 0 ? null : Math.min(...had),
    bytes: Buffer.byteLength(JSON.stringify(kept)) + pictureBytes,
    pictureBytes,
  };
}

/**
 * Reads the website picture `picture` of an archive into the new file `place` gives (null: only
 * checks it). One with other bytes than its hash names is left out; one that is otherwise not
 * what the list says refuses the archive.
 */
export async function readWebsitePicture(
  zip: yauzl.ZipFile,
  entry: yauzl.Entry,
  picture: ArchivedPicture,
  place: (picture: ArchivedPicture) => string | null,
  refused: Refuse,
): Promise<void> {
  const chunks: Buffer[] = [];
  const limit = PROJECT_ARCHIVE_LIMITS.websitePictureBytes;
  const streamed = await streamEntry(zip, entry, limit, null, chunks, refused);
  if (streamed.sha256 !== picture.sha256) return;
  if (streamed.length !== picture.bytes) {
    throw refused('a website picture is not the size listed');
  }
  const bytes = Buffer.concat(chunks, streamed.length);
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
