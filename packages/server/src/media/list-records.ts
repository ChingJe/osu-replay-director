/** What a whole entry of the list of media files (`media.json`) is, field by field, and how one with a damaged field is read. */

import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { ASSET_TYPES, SHA256_HEX } from '@ord/core';
import type { AssetType } from '@ord/core';
import { isFiniteNumber, isRecord, isString } from '../fs/json-guards.ts';
import type { FileRecord, LinkRecord } from './link-registry.ts';

interface Field {
  whole(value: unknown): boolean;
  /** What stands in for a value that is not whole (undefined: the field is absent); without it the entry cannot be used. */
  instead?(entry: Record<string, unknown>): unknown;
}

/** The fields of an entry that are not whole: the value in the file, and the one used for it. */
export type DamagedFields = Record<string, { inFile: unknown; used: unknown }>;

const absent = () => undefined;
const none = () => null;

/** A sound choice as the registry writes it: ascending track numbers, and `mix` only with two or more. */
function isSoundChoice(value: unknown): boolean {
  if (!isRecord(value) || typeof value.mix !== 'boolean' || !Array.isArray(value.tracks)) {
    return false;
  }
  const { tracks } = value;
  if (value.mix && tracks.length < 2) return false;
  return tracks.every(
    (track, place) =>
      Number.isInteger(track) &&
      (track as number) >= 0 &&
      (place === 0 || (track as number) > (tracks[place - 1] as number)),
  );
}

const isSource = (value: unknown): boolean =>
  isRecord(value) &&
  isFiniteNumber(value.bytes) &&
  isString(value.head) &&
  isString(value.tail) &&
  isString(value.options);

/** Only the file of a beatmap's video has one. */
const isOrigin = (value: unknown): boolean =>
  value === undefined ||
  (isRecord(value) &&
    isString(value.title) &&
    ['stable', 'lazer', 'imported'].includes(value.source as string));

const FILE_FIELDS: Readonly<Record<keyof FileRecord, Field>> = {
  origin: { whole: isString, instead: () => '' },
  converted: { whole: (value) => value === null || isString(value), instead: none },
  sounds: { whole: isSoundChoice, instead: absent },
  source: { whole: (value) => value === null || isSource(value), instead: none },
  beatmapVideo: { whole: isOrigin, instead: absent },
};

const LINK_FIELDS: Readonly<Record<keyof LinkRecord, Field>> = {
  path: { whole: isString },
  bytes: { whole: isFiniteNumber },
  head: { whole: isString },
  tail: { whole: isString },
  type: { whole: (value) => ASSET_TYPES.includes(value as AssetType) },
  video: { whole: (value) => typeof value === 'boolean' },
  name: { whole: isString, instead: (entry) => path.basename(String(entry.path)) },
  // No file has this time: the content is compared, and the time is registered again.
  mtimeMs: { whole: isFiniteNumber, instead: () => -1 },
  durationMs: { whole: (value) => value === null || isFiniteNumber(value), instead: none },
  linkedAt: {
    whole: (value) => isString(value) && Number.isFinite(Date.parse(value)),
    instead: () => new Date(0).toISOString(),
  },
  sounds: { whole: isSoundChoice, instead: absent },
  copy: {
    whole: (value) => value === null || (isString(value) && SHA256_HEX.test(value)),
    instead: none,
  },
  // A copy that may be used on its own is not the link's to remove.
  copyShared: {
    whole: (value) => value === undefined || typeof value === 'boolean',
    instead: () => true,
  },
  beatmapVideo: { whole: isOrigin, instead: absent },
};

interface ReadEntry<T> {
  record: T;
  damaged: DamagedFields;
}

function readEntry<T>(
  fields: Readonly<Record<string, Field>>,
  value: unknown,
): ReadEntry<T> | null {
  if (!isRecord(value)) return null;
  const record = { ...value };
  const damaged: DamagedFields = {};
  for (const [name, { whole, instead }] of Object.entries(fields)) {
    const inFile = value[name];
    if (whole(inFile)) continue;
    if (instead === undefined) return null;
    const used = instead(value);
    damaged[name] = { inFile, used };
    if (used === undefined) delete record[name];
    else record[name] = used;
  }
  return { record: record as T, damaged };
}

/** The entry `value` of a file held in the library; null when nothing of it can be used. */
export function readFileEntry(value: unknown): ReadEntry<FileRecord> | null {
  return readEntry(FILE_FIELDS, value);
}

/** The entry `value` of a linked file; null when it does not say which file is linked. */
export function readLinkEntry(value: unknown): ReadEntry<LinkRecord> | null {
  return readEntry(LINK_FIELDS, value);
}

export function isWhole(entry: ReadEntry<unknown> | null): boolean {
  return entry !== null && Object.keys(entry.damaged).length === 0;
}

/** `record` as it is written: a damaged field that was given no new value is written as it was in the file. */
function entryToWrite(record: object, damaged: DamagedFields = {}): object {
  const entry: Record<string, unknown> = { ...record };
  for (const [name, { inFile, used }] of Object.entries(damaged)) {
    if (isDeepStrictEqual(entry[name], used)) entry[name] = inFile;
  }
  return entry;
}

export function entriesToWrite(
  records: Readonly<Record<string, object>>,
  damaged: ReadonlyMap<string, DamagedFields>,
): Record<string, object> {
  return Object.fromEntries(
    Object.entries(records).map(([key, record]) => [key, entryToWrite(record, damaged.get(key))]),
  );
}

/** `damaged` without the entries that none of `lists` holds any more. */
export function damagedIn(
  damaged: ReadonlyMap<string, DamagedFields>,
  ...lists: readonly Readonly<Record<string, object>>[]
): Map<string, DamagedFields> {
  return new Map([...damaged].filter(([key]) => lists.some((list) => key in list)));
}
