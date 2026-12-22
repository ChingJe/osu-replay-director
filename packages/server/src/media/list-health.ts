/** Whether the list of media files (`media.json`) can be relied on to tell which copies the links read. */

import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { ASSET_TYPES, LINK_KEY, SHA256_HEX, isNewerFile } from '@ord/core';
import { atomicTemporaryTarget } from '../fs/atomic-write.ts';
import { isFiniteNumber, isRecord, isString } from '../fs/json-guards.ts';
import {
  MEDIA_FILE,
  MEDIA_FORMAT,
  MEDIA_VERSION,
  NEWER_LIST,
  isFileRecord,
  isLinkRecord,
} from './link-registry.ts';

/**
 * Why nothing may be cleaned up in the asset folder `folder` (a sentence for the user); null when
 * its list is sound in every field, or there is none, and no earlier list lies beside it.
 */
export async function whyNotCleaned(folder: string): Promise<string | null> {
  try {
    // The list first: one that is set aside meanwhile is then met under its other name.
    const problem = problemOf(await readFile(path.join(folder, MEDIA_FILE), 'utf8'));
    if (problem !== null) return problem;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return unread(MEDIA_FILE);
  }
  try {
    const aside = (await readdir(folder)).find(
      (name) => name.startsWith(`${MEDIA_FILE}.`) && atomicTemporaryTarget(name) === null,
    );
    return aside === undefined
      ? null
      : `An earlier list of media files, ${aside}, is in the assets folder of the library, so any file may be in use. To remove unused files again, move it to another folder.`;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? null : unread('the assets folder');
  }
}

const unread = (what: string): string =>
  `The list of media files could not be read (${what}), so any file may be in use.`;

const DAMAGED = `The list of media files, ${MEDIA_FILE}, is damaged, so any file may be in use. To remove unused files again, move it from the assets folder of the library to another folder: the files stay, but where they came from and the links to original files are forgotten, so link those files again.`;

function problemOf(text: string): string | null {
  let value: unknown = null;
  try {
    value = JSON.parse(text);
  } catch {
    // Told as damaged below.
  }
  if (isNewerFile(value, MEDIA_FORMAT, MEDIA_VERSION)) {
    return `${NEWER_LIST} Any file may be in use.`;
  }
  return isSound(value) ? null : DAMAGED;
}

function isSound(value: unknown): boolean {
  return (
    isRecord(value) &&
    value.format === MEDIA_FORMAT &&
    value.version === MEDIA_VERSION &&
    everyEntry(value.files, SHA256_HEX, isSoundFile) &&
    everyEntry(value.links, LINK_KEY, isSoundLink) &&
    (value.missingSince === undefined || everyEntry(value.missingSince, SHA256_HEX, isFiniteNumber))
  );
}

function everyEntry(value: unknown, key: RegExp, sound: (entry: unknown) => boolean): boolean {
  return (
    isRecord(value) &&
    Object.entries(value).every(([name, entry]) => key.test(name) && sound(entry))
  );
}

function isSoundFile(value: unknown): boolean {
  if (!isFileRecord(value)) return false;
  const { converted, source, beatmapVideo } = value;
  return (
    (converted === null || isString(converted)) &&
    (source === null || (isPrint(source) && isString(source.options))) &&
    isOrigin(beatmapVideo)
  );
}

function isSoundLink(value: unknown): boolean {
  if (!isLinkRecord(value)) return false;
  const { type, durationMs, linkedAt, copy, copyShared, beatmapVideo } = value;
  return (
    ASSET_TYPES.includes(type) &&
    (durationMs === null || isFiniteNumber(durationMs)) &&
    Number.isFinite(Date.parse(linkedAt)) &&
    (copy === null || (isString(copy) && SHA256_HEX.test(copy))) &&
    (copyShared === undefined || typeof copyShared === 'boolean') &&
    isOrigin(beatmapVideo)
  );
}

function isPrint(value: unknown): boolean {
  return (
    isRecord(value) && isFiniteNumber(value.bytes) && isString(value.head) && isString(value.tail)
  );
}

/** Only the file of a beatmap's video has one. */
function isOrigin(value: unknown): boolean {
  if (value === undefined) return true;
  return (
    isRecord(value) &&
    isString(value.title) &&
    ['stable', 'lazer', 'imported'].includes(value.source as string)
  );
}
