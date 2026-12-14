/**
 * Putting a version of a style back into its folder, so that whoever edits the folder goes on
 * from it. The only place this feature writes in the person's folder, and it writes only names a
 * style pack may hold (`style.json`, `LICENSE.txt`, `preview.png`, files of `images/` and
 * `fonts/` named as a pack names them): any other file the folder has (the guide, the schemas,
 * what an editor or version control keeps) is left as it is, links are never followed, and
 * `images` and `fonts` must be plain folders.
 *
 * Nothing the person saved after the folder was last read is ever lost. The caller says what the
 * folder held when it was read ({@link Seen}: the SHA-256 of each file of a pack's names), and a
 * file is replaced, renamed or removed only while it still holds those very bytes (compared as
 * bytes, not by time, right before the change); a file that is there and was not seen, or whose
 * bytes differ, stops the write, changes nothing more and is answered as `changed`. Before the
 * first change every file that would be touched is compared once, so a folder that changed since
 * the read is left as it is.
 *
 * The order leaves the folder readable as far as it can: pictures and fonts first (a file that
 * the old `style.json` does not name is no worse than one it names that is gone), then
 * `style.json`, and last the files the version does not have. Each file is written to a
 * temporary file that takes the old one's place, and a file that already holds the very bytes is
 * not written at all. Names that differ only in case, on a disk that does not tell them apart,
 * are one name: the file is renamed to the version's spelling and never removed as surplus.
 * A failure names the file and stops; what is in the folder then is read like any other change.
 *
 * The one gap that stays is the moment between the comparison and the rename that follows it:
 * a save landing exactly there is replaced; no file system call can close it.
 */

import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { STYLE_PACK_JSON_NAME, styleEntryKind } from '@ord/core';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { retryWhileLocked } from '../fs/file-locks.ts';
import { caseInsensitiveAt } from '../installs/folder-overlap.ts';

/** The folders a style may hold files in. */
const PACK_FOLDERS = ['images', 'fonts'] as const;

/** The waits while another program holds a file open that has to be compared: about two seconds. */
const LOCK_WAITS_MS = [25, 50, 100, 200, 400, 500, 500];

/** What a folder held when it was read: the SHA-256 (hex) of each file a pack may hold, by name as the disk spells it. */
export type Seen = ReadonlyMap<string, string>;

/** A failure, with the file it is about (relative to the folder). */
export class WriteProblem extends Error {
  readonly file: string;

  constructor(file: string, reason: string) {
    super(`${file}: ${reason}`);
    this.name = 'WriteProblem';
    this.file = file;
  }
}

/** The folder changed after it was read: the file that showed it. */
class Changed extends Error {
  readonly file: string;

  constructor(file: string) {
    super(`${file}: changed`);
    this.name = 'Changed';
    this.file = file;
  }
}

/** What a failure of the file system says in words: `could not be written` and so on, and why when it is known. */
function reason(error: unknown, done: 'written' | 'removed' | 'renamed' = 'written'): string {
  const failed = `could not be ${done}`;
  switch ((error as NodeJS.ErrnoException | null)?.code) {
    case 'ENOSPC':
      return `${failed}: the drive is full`;
    case 'EACCES':
    case 'EPERM':
      return `${failed}: it is not allowed`;
    case 'EROFS':
      return `${failed}: the place is read-only`;
    case 'EBUSY':
      return `${failed}: it is in use`;
    default:
      return failed;
  }
}

function sha256Of(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** The kind of what is at `file`: a plain file, a plain folder, something else, or nothing. */
async function kindAt(file: string): Promise<'file' | 'folder' | 'other' | 'nothing'> {
  try {
    const info = await lstat(file);
    return info.isFile() ? 'file' : info.isDirectory() ? 'folder' : 'other';
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'nothing';
    throw error;
  }
}

/** Whether `name` (as a disk spells it) is a name a style pack may hold, on a disk that does or does not tell case apart. */
function isPackName(name: string, caseInsensitive: boolean): boolean {
  if (styleEntryKind(name) !== null) return true;
  if (!caseInsensitive) return false;
  const lower = name.toLowerCase();
  return styleEntryKind(lower) !== null || lower === 'license.txt';
}

/** The files of the folder `root` that have a name a pack may hold, as the disk spells them; links and folders are left out. */
async function packNamesOn(root: string, caseInsensitive: boolean): Promise<string[]> {
  const names: string[] = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (entry.isFile() && isPackName(entry.name, caseInsensitive)) names.push(entry.name);
  }
  for (const folder of PACK_FOLDERS) {
    if ((await kindAt(path.join(root, folder)).catch(() => 'other')) !== 'folder') continue;
    for (const entry of await readdir(path.join(root, folder), { withFileTypes: true })) {
      const name = `${folder}/${entry.name}`;
      if (entry.isFile() && isPackName(name, caseInsensitive)) names.push(name);
    }
  }
  return names;
}

/**
 * What the folder `root` holds now, as {@link Seen}. Throws when a file cannot be read (a lock).
 */
export async function snapshotPackFiles(
  root: string,
  caseInsensitive?: boolean,
): Promise<Map<string, string>> {
  const insensitive = caseInsensitive ?? (await caseInsensitiveAt(root));
  const seen = new Map<string, string>();
  for (const name of await packNamesOn(root, insensitive)) {
    seen.set(name, sha256Of(await readFile(path.join(root, ...name.split('/')))));
  }
  return seen;
}

/** What to do with the names of a folder to make it hold the names of a version. */
export interface NamePlan {
  /** Files that hold a version's name in another case: the disk's name, and the version's. */
  renames: { from: string; to: string }[];
  /** Disk names the version does not have. */
  surplus: string[];
}

/**
 * Which names of the disk are the version's under another case, and which are surplus. The
 * decision is a function of two lists of names and of whether the disk tells case apart (where
 * it does not, `glow.PNG` and `glow.png` are one file).
 */
export function planNames(
  versionNames: readonly string[],
  diskNames: readonly string[],
  caseInsensitive: boolean,
): NamePlan {
  const plan: NamePlan = { renames: [], surplus: [] };
  const version = new Set(versionNames);
  const onDisk = new Set(diskNames);
  const byFold = new Map<string, string>();
  if (caseInsensitive) for (const name of versionNames) byFold.set(name.toLowerCase(), name);
  for (const name of diskNames) {
    if (version.has(name)) continue;
    const spelling = caseInsensitive ? byFold.get(name.toLowerCase()) : undefined;
    // A disk that ignores case has the name once: it cannot be both spellings.
    if (spelling !== undefined && !onDisk.has(spelling)) {
      plan.renames.push({ from: name, to: spelling });
    } else if (spelling === undefined) {
      plan.surplus.push(name);
    }
  }
  return plan;
}

/** Where the writer lets the caller in: called before and after every step, so that a test can change the folder at each of them. */
export interface WriteHooks {
  at(point: string): void | Promise<void>;
}

export interface WriteOptions {
  /** Whether the disk ignores the case of names; found out from the folder when not given. */
  caseInsensitive?: boolean;
  hooks?: WriteHooks;
  /** Asked once, before the first change: true leaves the folder as it is. */
  shouldStop?: () => boolean;
}

/** What writing came to. */
export type WriteOutcome =
  | { status: 'written' }
  /** `shouldStop` said so before anything was changed. */
  | { status: 'stopped' }
  /** The folder holds something the read did not see; nothing more was changed. */
  | { status: 'changed'; file: string };

type Step =
  | { kind: 'rename'; from: string; to: string }
  | { kind: 'put'; name: string }
  | { kind: 'remove'; name: string };

const stepName = (step: Step): string =>
  step.kind === 'rename' ? `rename:${step.from}` : `${step.kind}:${step.name}`;

/** Makes sure `images` and `fonts` are plain folders where `files` needs them (made when missing). */
async function prepareFolders(root: string, files: ReadonlyMap<string, Uint8Array>): Promise<void> {
  for (const folder of PACK_FOLDERS) {
    const place = path.join(root, folder);
    let kind: Awaited<ReturnType<typeof kindAt>>;
    try {
      kind = await kindAt(place);
    } catch (error) {
      throw new WriteProblem(folder, reason(error));
    }
    if (kind === 'file' || kind === 'other') throw new WriteProblem(folder, 'is not a folder');
    if (kind === 'nothing' && [...files.keys()].some((name) => name.startsWith(`${folder}/`))) {
      try {
        await mkdir(place);
      } catch (error) {
        throw new WriteProblem(folder, reason(error));
      }
    }
  }
}

/**
 * Writes `files` (by name inside the style, `style.json` among them) into the folder `root`, so
 * that the folder holds exactly those files of a style, unless that would lose what the folder
 * holds now beyond `seen` (see the top of this file). Throws a {@link WriteProblem} naming the
 * file that could not be written.
 */
export async function writeVersionInto(
  root: string,
  files: ReadonlyMap<string, Uint8Array>,
  seen: Seen,
  options: WriteOptions = {},
): Promise<WriteOutcome> {
  const style = files.get(STYLE_PACK_JSON_NAME);
  if (style === undefined) throw new WriteProblem(STYLE_PACK_JSON_NAME, 'is not in the version');
  if ((await kindAt(root).catch(() => 'nothing')) !== 'folder') {
    throw new WriteProblem('.', 'is not a folder any more');
  }
  const insensitive = options.caseInsensitive ?? (await caseInsensitiveAt(root));
  const hooks = options.hooks;
  /** What each file may hold for it to be replaced: what was seen, as the renames go on. */
  const known = new Map(seen);
  const at = async (point: string): Promise<void> => {
    await hooks?.at(point);
  };
  const absolute = (name: string): string => path.join(root, ...name.split('/'));

  /** The kind of what is at `name`; a folder or a link there is refused, it is not the pack's file. */
  const plainOrNothing = async (name: string): Promise<'file' | 'nothing'> => {
    const kind = await kindAt(absolute(name)).catch((error: unknown) => {
      throw new WriteProblem(name, reason(error));
    });
    if (kind === 'folder' || kind === 'other') throw new WriteProblem(name, 'is not a plain file');
    return kind;
  };

  /** Throws {@link Changed} when `name` holds what the read did not see and is not `content` either. */
  const guard = async (name: string, content: Uint8Array | null): Promise<void> => {
    let bytes: Buffer;
    try {
      bytes = await retryWhileLocked(() => readFile(absolute(name)), { delaysMs: LOCK_WAITS_MS });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw new WriteProblem(name, reason(error));
    }
    const hash = sha256Of(bytes);
    if (content !== null && hash === sha256Of(content)) return;
    if (known.get(name) !== hash) throw new Changed(name);
  };

  try {
    await prepareFolders(root, files);
    await at('start');
    const versionNames = [...files.keys()].sort();
    const plan = planNames(versionNames, await packNamesOn(root, insensitive), insensitive);
    const steps: Step[] = [
      ...plan.renames.map((move): Step => ({ kind: 'rename', ...move })),
      ...versionNames
        .filter((name) => name !== STYLE_PACK_JSON_NAME)
        .map((name): Step => ({ kind: 'put', name })),
      { kind: 'put', name: STYLE_PACK_JSON_NAME },
      ...plan.surplus.map((name): Step => ({ kind: 'remove', name })),
    ];
    // Everything that would be touched is compared before anything is changed.
    const renamedTo = new Set(plan.renames.map((move) => move.to));
    for (const step of steps) {
      if (step.kind === 'rename') await guard(step.from, null);
      else if (step.kind === 'remove') await guard(step.name, null);
      else if (!renamedTo.has(step.name)) {
        await plainOrNothing(step.name);
        await guard(step.name, files.get(step.name)!);
      }
    }
    if (options.shouldStop?.() === true) return { status: 'stopped' };

    for (const step of steps) {
      await at(`before:${stepName(step)}`);
      if (step.kind === 'rename') {
        await guard(step.from, null);
        try {
          await rename(absolute(step.from), absolute(step.to));
        } catch (error) {
          throw new WriteProblem(step.from, reason(error, 'renamed'));
        }
        known.set(step.to, known.get(step.from)!);
        known.delete(step.from);
      } else if (step.kind === 'remove') {
        // What is left is removed only while the `style.json` just written still stands: one saved
        // since may name the file.
        await guard(STYLE_PACK_JSON_NAME, style);
        await guard(step.name, null);
        try {
          await rm(absolute(step.name));
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
            throw new WriteProblem(step.name, reason(error, 'removed'));
          }
        }
      } else {
        const content = files.get(step.name)!;
        const target = absolute(step.name);
        const kind = await plainOrNothing(step.name);
        await guard(step.name, content);
        const same = kind === 'file' && sha256Of(await readFile(target)) === sha256Of(content);
        if (!same) {
          try {
            await writeFileAtomic(target, content, {
              beforeRename: async () => {
                await at(`beforeRename:${step.name}`);
                await guard(step.name, content);
              },
            });
          } catch (error) {
            if (error instanceof Changed || error instanceof WriteProblem) throw error;
            throw new WriteProblem(step.name, reason(error));
          }
        }
      }
      await at(`after:${stepName(step)}`);
    }
  } catch (error) {
    if (error instanceof Changed) return { status: 'changed', file: error.file };
    throw error;
  }
  return { status: 'written' };
}
