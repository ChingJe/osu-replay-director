/**
 * The real folder behind a link: listing it, reading and checking it, and the text of what went
 * wrong. Reading is the checks of `--style-check` (`readStyleFolder`), so what is refused here is
 * refused there, in the same words; nothing in the folder is written (writing a version back is
 * `write-version.ts`). Links inside the folder are never followed.
 */

import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import { draftStyleId } from '@ord/core';
import {
  fingerprintStyleFolder,
  folderProblemText,
  readStyleFolder,
} from '../style-packs/folder.ts';
import type { FolderPack } from '../style-packs/folder.ts';
import { draftContentHash } from '../style-packs/drafts.ts';
import type { FolderRead as ReadResult } from './link-watch.ts';
import { MAX_PROBLEM_LINES } from './link-state.ts';
import type { Listing } from './link-state.ts';

/** What a folder that holds a whole look is told. */
const WHOLE_LOOK_PROBLEM =
  'This folder holds a whole look (layout.json). Open the folder of one style.';

/** The reason a failure of the file system is told as: its code, which says more than a message with a path. */
function reasonOf(error: unknown): string {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return typeof code === 'string' ? code : 'an unknown error';
}

/**
 * The folder `chosen` by its real path: the path that does not change when a link on the way is
 * moved, so that a folder is the same folder however it was reached. A path that cannot be
 * resolved (a share that refuses it) is taken as it is, made absolute.
 */
export async function realFolder(chosen: string): Promise<string> {
  try {
    return await realpath(chosen);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') throw error;
    return path.resolve(chosen);
  }
}

/** Lists the files of the style folder `root`; never throws. */
export async function listFolder(root: string): Promise<Listing> {
  try {
    // The folder is the one chosen: when it became a link it is not that folder any more.
    if (!(await lstat(root)).isDirectory()) return { kind: 'missing' };
    return { kind: 'found', print: await fingerprintStyleFolder(root) };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return { kind: 'missing' };
    return { kind: 'failed', message: `The folder could not be listed (${reasonOf(error)}).` };
  }
}

/** The problems of a folder as the page lists them: the lines of the first {@link MAX_PROBLEM_LINES}, and how many more. */
function problemLines(problems: readonly Parameters<typeof folderProblemText>[0][]): {
  lines: string[];
  omitted: number;
} {
  return {
    lines: problems.slice(0, MAX_PROBLEM_LINES).map(folderProblemText),
    omitted: Math.max(0, problems.length - MAX_PROBLEM_LINES),
  };
}

/** Reads and checks the style folder `root`; never throws. */
export async function readFolder(root: string): Promise<ReadResult<FolderPack>> {
  try {
    const read = await readStyleFolder(root, true);
    if (read.kind === 'look') {
      return {
        outcome: { kind: 'problems', lines: [WHOLE_LOOK_PROBLEM], omitted: 0 },
        payload: null,
      };
    }
    const pack = read.packs.get('');
    if (read.problems.length > 0 || pack === undefined) {
      return { outcome: { kind: 'problems', ...problemLines(read.problems) }, payload: null };
    }
    const id = draftStyleId(draftContentHash(root, pack.files), pack.pack.manifest.id);
    return { outcome: { kind: 'good', id, type: pack.pack.manifest.type }, payload: pack };
  } catch (error) {
    return {
      outcome: {
        kind: 'unreadable',
        message: `The folder could not be read (${reasonOf(error)}).`,
      },
      payload: null,
    };
  }
}
