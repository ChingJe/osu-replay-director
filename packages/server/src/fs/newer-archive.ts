import type yauzl from 'yauzl';
import { isNewerFile, madeByNewer } from '@ord/core';
import { OrdError } from '../errors.ts';
import { readEntryBytes, utf8Strict } from './zip.ts';

/** The JSON file that says of which format an archive is. */
interface FormatEntry {
  name: string;
  limit: number;
  format: string;
  version: number;
  /** What the archive holds, as a sentence starts: "This project". */
  what: string;
}

/** Throws when `value`, the parsed JSON of an archive, is of a later format than is read. */
export function refuseNewer(value: unknown, { format, version, what }: FormatEntry): void {
  if (isNewerFile(value, format, version)) throw new OrdError('INVALID_ARCHIVE', madeByNewer(what));
}

const unusable = (problem: string): OrdError => new OrdError('INVALID_ARCHIVE', problem);

/**
 * {@link refuseNewer} for an archive whose files are not those the format has: a later version may
 * have added some. What else is wrong with it is the caller's to say.
 */
export async function refuseNewerArchive(
  zip: yauzl.ZipFile,
  byName: ReadonlyMap<string, yauzl.Entry>,
  json: FormatEntry,
): Promise<void> {
  const entry = byName.get(json.name);
  if (entry === undefined) return;
  let value: unknown;
  try {
    const bytes = await readEntryBytes(zip, entry, json.limit, unusable);
    value = JSON.parse(utf8Strict.decode(bytes));
  } catch {
    return;
  }
  refuseNewer(value, json);
}
