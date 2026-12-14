/**
 * The real folder behind a link: listing it, reading and checking it, and the text of what went
 * wrong. Reading is the checks of `--style-check` (`readStyleFolder`), so what is refused here is
 * refused there, in the same words; nothing in the folder is written (writing a version back is
 * `write-version.ts`). Links inside the folder are never followed.
 */

import { createHash } from 'node:crypto';
import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import { draftStyleId } from '@ord/core';
import {
  fingerprintStyleFolder,
  folderProblemText,
  layoutText,
  readStyleFolder,
} from '../style-packs/folder.ts';
import type { FolderPack } from '../style-packs/folder.ts';
import { draftContentHash } from '../style-packs/drafts.ts';
import type { FolderRead as ReadResult } from './link-watch.ts';
import { MAX_PROBLEM_LINES } from './link-state.ts';
import type { Listing } from './link-state.ts';

/** What a folder that holds a whole look is told when a style is wanted. */
export const WHOLE_LOOK_PROBLEM =
  'This folder holds a whole look (layout.json), not one style. Use Open style folder in the Layouts tab.';

/** What a folder that holds one style is told when a whole look is wanted. */
export const ONE_STYLE_PROBLEM =
  'This folder holds one style (style.json), not a whole look. Use Open style folder in the Style section of an element.';

/** What a folder that holds neither is told when a whole look is wanted. */
const NO_LAYOUT_PROBLEM = 'layout.json: is missing';

/** The checked files of a look folder: the style of each place, and `layout.json` as written. */
export interface LookPayload {
  /** The styles that passed, by place (`styles/combo`, `cards/results`, `thumbnail`). */
  packs: ReadonlyMap<string, FolderPack>;
  layout: Buffer;
}

/** What a link reads of its folder: one style, or a whole look. */
export type FolderPayload = FolderPack | LookPayload;

/** Whether `payload` is the files of a look. */
export function isLookPayload(payload: FolderPayload): payload is LookPayload {
  return 'packs' in payload;
}

/** The folder of `place` (`styles/combo`) inside the look folder `root`. */
export function placeFolder(root: string, place: string): string {
  return path.join(root, ...place.split('/'));
}

/**
 * The id a version of a look has: it is the same for two reads when, and only when, every place
 * has the same draft and `layout.json` the same bytes.
 */
export function lookVersionId(
  styles: Readonly<Record<string, string>>,
  layoutSha256: string,
): string {
  const hash = createHash('sha256');
  hash.update('look\0');
  for (const place of Object.keys(styles).sort()) hash.update(`${place}\0${styles[place]}\0`);
  hash.update(layoutSha256);
  return `look-${hash.digest('hex').slice(0, 32)}`;
}

/** The SHA-256 of `bytes`, hex. */
export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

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

/** The draft id each place of a look has, by place. */
export function draftIdsOf(
  root: string,
  packs: ReadonlyMap<string, FolderPack>,
): Record<string, string> {
  const styles: Record<string, string> = {};
  for (const [place, pack] of packs) {
    styles[place] = draftStyleId(
      draftContentHash(placeFolder(root, place), pack.files),
      pack.pack.manifest.id,
    );
  }
  return styles;
}

/** Reads and checks the look folder `root`; never throws. */
export async function readLook(root: string): Promise<ReadResult<LookPayload>> {
  try {
    const read = await readStyleFolder(root, true);
    if (read.kind === 'style') {
      const oneStyle = read.packs.has('');
      return {
        outcome: {
          kind: 'problems',
          lines: [oneStyle ? ONE_STYLE_PROBLEM : NO_LAYOUT_PROBLEM],
          omitted: 0,
        },
        payload: null,
      };
    }
    if (read.problems.length > 0 || read.layoutBytes === null) {
      return { outcome: { kind: 'problems', ...problemLines(read.problems) }, payload: null };
    }
    const styles = draftIdsOf(root, read.packs);
    const sha256 = sha256Hex(read.layoutBytes);
    return {
      outcome: {
        kind: 'good',
        id: lookVersionId(styles, sha256),
        type: null,
        styles,
        layout: { sha256, text: layoutText(read.layoutBytes) },
      },
      payload: { packs: read.packs, layout: read.layoutBytes },
    };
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
