import { lstat, readlink } from 'node:fs/promises';
import path from 'node:path';
import type { LinkWait } from '@ord/core';
import { dataPaths } from '../data-dir.ts';
import type { DataPaths } from '../data-dir.ts';
import { isFolder } from '../fs/is-folder.ts';
import { folderContains } from '../inside.ts';
import { realPathOf, realPathOrGiven } from './folder-overlap.ts';
import { within } from './questions.ts';

const LINK_LIMIT_MS = 30_000;
const SLOW_MS = 3000;
// Node has four file threads, and one that waits for a drive is taken: the last is for the files
// of the library that opens instead.
const MOST_ASKED = 3;

interface Lead {
  real: string;
  state: 'there' | 'missing' | 'noAnswer';
}

export interface LibraryPlace extends Lead {
  name: keyof DataPaths;
  folder: string;
  outward: boolean;
}

/** By where the link says it leads. One that does not answer is joined, not asked again. */
const asking = new Map<string, Promise<Lead>>();
const waiting: (() => void)[] = [];
let asked = 0;

async function askLead(link: string, place: string): Promise<Lead> {
  while (asked >= MOST_ASKED) await new Promise<void>((resolve) => waiting.push(resolve));
  asked++;
  try {
    const real = await realPathOf(link).catch(() => place);
    return { real, state: (await isFolder(link)) ? 'there' : 'missing' };
  } finally {
    asked--;
    asking.delete(place);
    waiting.shift()?.();
  }
}

export type TellWait = (wait: LinkWait | null) => void;

/** Tells `tell` of the first of the links that are slow to answer, and null when none is left. */
function slowLinks(tell: TellWait) {
  const slow = new Set<LinkWait>();
  const say = (): void => tell([...slow][0] ?? null);
  return async <T>(wait: LinkWait, answer: Promise<T>): Promise<T> => {
    const timer = setTimeout(() => {
      slow.add(wait);
      if (slow.size === 1) say();
    }, SLOW_MS);
    try {
      return await answer;
    } finally {
      clearTimeout(timer);
      if (slow.delete(wait)) say();
    }
  };
}

async function leadOf(link: string, watch: ReturnType<typeof slowLinks>): Promise<Lead> {
  const place = path.resolve(path.dirname(link), await readlink(link));
  let answer = asking.get(place);
  if (answer === undefined) {
    answer = askLead(link, place);
    asking.set(place, answer);
  }
  const lead = within(answer, LINK_LIMIT_MS, { real: place, state: 'noAnswer' as const });
  return watch({ name: path.basename(link), place }, lead);
}

function isLink(folder: string): Promise<boolean> {
  return lstat(folder).then(
    (info) => info.isSymbolicLink(),
    () => false,
  );
}

/** The library itself first. */
export async function libraryPlaces(
  root: string,
  tell: TellWait = () => {},
): Promise<LibraryPlace[]> {
  const watch = slowLinks(tell);
  const { root: _, ...folders } = dataPaths(root);
  const realRoot = await realPathOrGiven(root);
  const places = Object.entries(folders).map(async ([key, folder]): Promise<LibraryPlace> => {
    const name = key as keyof DataPaths;
    if (await isLink(folder)) {
      const lead = await leadOf(folder, watch);
      return { name, folder, ...lead, outward: !folderContains(realRoot, lead.real, false) };
    }
    // A plain folder is not asked where it leads: some drives do not tell (RAM disks).
    const real = path.join(realRoot, path.basename(folder));
    return { name, folder, real, state: 'there', outward: false };
  });
  return [
    { name: 'root', folder: root, real: realRoot, state: 'there', outward: false },
    ...(await Promise.all(places)),
  ];
}

export function leadsElsewhere([library, ...folders]: readonly LibraryPlace[]): boolean {
  return library!.real !== path.resolve(library!.folder) || folders.some(({ outward }) => outward);
}

/** Folders that a library makes when it opens, which cannot be made in the place of a link. */
const MADE = ['songs', 'skins', 'replays', 'scratch'];

export function brokenLinkIn(places: readonly LibraryPlace[]): LibraryPlace | undefined {
  return places.find(
    ({ name, state }) => state === 'noAnswer' || (state === 'missing' && MADE.includes(name)),
  );
}
