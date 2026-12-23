import { lstat, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import type { LeftBehind, LeftFiles } from '@ord/core';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { isRecord } from '../fs/json-guards.ts';
import { readOwnJson } from '../fs/own-json.ts';
import { isPrint } from './file-print.ts';
import type { PairPrint } from './file-print.ts';

export const MOVE_RECORD_FILE = 'library-move.json';

const VERSION = 1;
const NAMES_TOLD = 3;

export interface MoveRecord {
  /** The settings name the same (`moveId`). */
  id: string;
  from: string;
  to: string;
  /** The real paths of the three when the move began (see `Place`). */
  real: { from: string | null; to: string | null; aside: string | null };
  /** The name `from` may have been given instead (see `asideName`). */
  aside: string;
  /**
   * By path relative to the library folder, as `dirs`: how the original and its copy (in this
   * order) were when they were compared.
   */
  files: ReadonlyMap<string, PairPrint>;
  dirs: ReadonlySet<string>;
  /** What the user heard of already, while other files are still to be removed. */
  told?: LeftBehind | undefined;
  /** A library was opened in `from` since: nothing there is of this move any more. */
  reopened?: true | undefined;
}

/** An old library that lacks files; it never takes the place of the library again. */
export interface PartLibrary {
  folder: string;
  complete: string;
}

export interface MoveRecords {
  move: MoveRecord | null;
  /** Not told yet. */
  left: LeftBehind[];
  parts: PartLibrary[];
}

function isText(value: unknown): value is string {
  return typeof value === 'string';
}

function parseLeft(value: unknown): LeftBehind | null {
  if (!isRecord(value) || !isText(value.folder) || !Array.isArray(value.names)) return null;
  if (typeof value.count !== 'number') return null;
  const { what, folder, count } = value;
  const names = value.names.filter(isText);
  const files = { folder, names, count };
  if (what === 'part') {
    return isText(value.complete) ? { what, ...files, complete: value.complete } : null;
  }
  return { what: what === 'copies' || what === 'library' ? what : 'old', ...files };
}

function parsePart(value: unknown): PartLibrary | null {
  if (!isRecord(value) || !isText(value.folder) || !isText(value.complete)) return null;
  return { folder: value.folder, complete: value.complete };
}

/** Null when nothing of it stays. */
export function leftIn(
  what: Exclude<LeftBehind['what'], 'part'>,
  folder: string,
  names: readonly string[],
): LeftBehind | null {
  return names.length === 0 ? null : { what, ...firstOf(folder, names) };
}

export function firstOf(folder: string, names: readonly string[]): LeftFiles {
  return { folder, names: names.slice(0, NAMES_TOLD), count: names.length };
}

function parseReal(value: unknown): MoveRecord['real'] | null {
  if (!isRecord(value)) return null;
  const { from, to, aside } = value;
  const isReal = (real: unknown): real is string | null => real === null || isText(real);
  return isReal(from) && isReal(to) && isReal(aside) ? { from, to, aside } : null;
}

function parseMove(value: unknown): MoveRecord | null {
  if (!isRecord(value) || !isText(value.id) || !isText(value.from)) return null;
  if (!isText(value.to) || !isText(value.aside)) return null;
  const real = parseReal(value.real);
  if (real === null) return null;
  if (!Array.isArray(value.files) || !Array.isArray(value.dirs)) return null;
  const files = new Map<string, PairPrint>();
  for (const file of value.files as unknown[]) {
    if (!Array.isArray(file)) return null;
    const [name, old, copy] = file as unknown[];
    if (!isText(name) || !isPrint(old) || !isPrint(copy)) return null;
    files.set(name, [old, copy]);
  }
  const told = parseLeft(value.told) ?? undefined;
  const dirs = new Set(value.dirs.filter(isText));
  const { id, from, to, aside } = value;
  const reopened = value.reopened === true ? true : undefined;
  return { id, from, to, real, aside, files, dirs, told, reopened };
}

function parse(value: unknown): MoveRecords | null {
  if (!isRecord(value) || value.version !== VERSION) return null;
  const left = (Array.isArray(value.left) ? value.left : []).map(parseLeft);
  const parts = (Array.isArray(value.parts) ? value.parts : []).map(parsePart);
  return {
    move: parseMove(value.move),
    left: left.filter((each) => each !== null),
    parts: parts.filter((each) => each !== null),
  };
}

function textOf({ move, left, parts }: MoveRecords): string {
  const files = [...(move?.files ?? [])].map(([name, pair]) => [name, ...pair]);
  const written = move === null ? null : { ...move, files, dirs: [...move.dirs] };
  return JSON.stringify({ version: VERSION, move: written, left, parts });
}

export class MoveRecordFile {
  readonly #file: string;
  readonly #warn: (message: string, error?: unknown) => void;
  #edits: Promise<void> = Promise.resolve();

  constructor(settingsFile: string, warn: (message: string, error?: unknown) => void) {
    this.#file = path.join(path.dirname(settingsFile), MOVE_RECORD_FILE);
    this.#warn = warn;
  }

  /** Nothing when the file cannot be used. */
  async read(): Promise<MoveRecords> {
    const nothing: MoveRecords = { move: null, left: [], parts: [] };
    try {
      const read = await readOwnJson(this.#file, parse);
      if (read.state === 'ok') return read.value;
      if (read.state !== 'missing') this.#warn(`${MOVE_RECORD_FILE} is damaged.`);
    } catch (error) {
      this.#warn(`${MOVE_RECORD_FILE} could not be read.`, error);
    }
    return nothing;
  }

  update(change: (records: MoveRecords) => MoveRecords): Promise<void> {
    const edit = this.#edits.then(async () => {
      const next = change(await this.read());
      const nothing = next.move === null && next.left.length + next.parts.length === 0;
      if (nothing) return rm(this.#file, { force: true });
      await mkdir(path.dirname(this.#file), { recursive: true });
      await writeFileAtomic(this.#file, textOf(next));
    });
    this.#edits = edit.catch(() => {});
    return edit;
  }
}

/** Whether `folder` still holds everything of the old library that the move copied. */
export async function isWholeIn(folder: string, { files, dirs }: MoveRecord): Promise<boolean> {
  const at = (name: string) => lstat(path.join(folder, name)).catch(() => null);
  for (const name of dirs) if ((await at(name))?.isDirectory() !== true) return false;
  for (const name of files.keys()) if ((await at(name))?.isFile() !== true) return false;
  return true;
}

/** The old folders of moves that hold only a part of a library. */
export async function partFolders(
  settingsFile: string,
  warn: (message: string, error?: unknown) => void,
): Promise<string[]> {
  const { move, parts } = await new MoveRecordFile(settingsFile, warn).read();
  const folders = parts.map(({ folder }) => folder);
  return move === null || (await isWholeIn(move.aside, move)) ? folders : [...folders, move.aside];
}
