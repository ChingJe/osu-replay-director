/** What the lists of media files (`media.json`) that cannot be used whole, in place or set aside, say of the files. */

import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { assetKeysIn } from '@ord/core';
import { MEDIA_FILE, NotThisRegistry, parseRecords } from './link-registry.ts';

export interface ListDoubts {
  /** The keys these lists name: the copies of links among them, which nothing else tells. */
  named: ReadonlySet<string>;
  /** Why any file may be the copy of a link (a sentence for the user); null when that is known. */
  why: string | null;
  /** `media.json` is of this version, or there is none. */
  usable: boolean;
}

/** The names the registry gives to a list it sets aside. */
const SET_ASIDE = /^media\.json\.(?:damaged|version-0)-/;

export async function listDoubts(folder: string): Promise<ListDoubts> {
  const named = new Set<string>();
  let why: string | null = null;
  // `media.json` first: one that is set aside meanwhile is then met under its other name too.
  const usable = await readList(MEDIA_FILE);
  for (const name of await asideNames()) await readList(name);
  return { named, why, usable };

  async function asideNames(): Promise<string[]> {
    try {
      return (await readdir(folder)).filter((name) => SET_ASIDE.test(name));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') why ??= unread('The library folder');
      return [];
    }
  }

  async function readList(name: string): Promise<boolean> {
    let text: string;
    try {
      text = await readFile(path.join(folder, name), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return true;
      why ??= unread(`The list of media files (${name})`);
      return false;
    }
    try {
      const { newerKeys, other } = parseRecords(text);
      for (const key of newerKeys ?? assetKeysIn(JSON.stringify(other.links))) named.add(key);
      return newerKeys === null;
    } catch (error) {
      if (!(error instanceof NotThisRegistry)) throw error;
      for (const key of assetKeysIn(text)) named.add(key);
      if (!error.whole) why ??= damaged(name);
      return false;
    }
  }
}

const unread = (what: string): string => `${what} could not be read, so any file may be in use.`;

const damaged = (name: string): string =>
  name === MEDIA_FILE
    ? `The list of media files (${name}) is damaged, so any file may be in use.`
    : `An earlier list of media files (${name}, in the assets folder of the library) was damaged, so any file may be in use.`;
