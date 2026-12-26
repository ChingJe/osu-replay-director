/**
 * Reading a folder of styles (see core's `style-folders/names.ts`): one style (`style.json` and its
 * pictures and fonts) or a whole look (`layout.json` and a folder for each style it uses).
 *
 * A folder is data from outside, like an archive: nothing in it is trusted. It is walked without
 * following links (a link, or anything that is not a plain file, is refused), a style's files get
 * the limits of an archive's entries (their number, their names, their sizes, in all), the
 * files are read with a bound of their own, and the checks that follow are the ones an installed
 * file gets (`checkPackFiles`), so the same texts come out. Every problem is listed, each with
 * the file it is in; nothing is written.
 */

import { lstat, open, readdir } from 'node:fs/promises';
import path from 'node:path';
import {
  STYLE_ENTRY_LIMITS,
  STYLE_PACK_JSON_NAME,
  STYLE_PACK_LIMITS,
  shownName,
  styleArchiveProblem,
  styleEntryKind,
  styleJsonLimit,
} from '@ord/core';
import {
  GUIDE_FILE_NAME,
  LAYOUT_FILE_NAME,
  SCHEMA_FOLDER_NAME,
  VALUES_FILE_NAME,
  allRoles,
  checkFolderLayout,
  folderRole,
  readLayoutFile,
  roleFolder,
} from '@ord/core/style-folders';
import type { ArchiveEntry, StylePackError, ValidatedStylePack } from '@ord/core';
import type { FolderStyle, LayoutFile } from '@ord/core/style-folders';
import { checkPackFiles, packJsonValue } from './pack-files.ts';
import type { PackFile } from './pack-files.ts';
import { utf8Strict } from '../fs/zip.ts';
import { packedBytesIfLarge, tooLarge } from './write-archive.ts';

/** One problem of a folder: the file it is in (relative to the folder), the place in it and what. */
export interface FolderProblem {
  /** `style.json`, `styles/combo/images/frame.png`, `layout.json`. */
  file: string;
  /** The place inside a JSON file (`root[0].fill`), or null. */
  path: string | null;
  message: string;
}

/** The text a problem is printed as: the same words an install shows, with the file first. */
export function folderProblemText(problem: FolderProblem): string {
  const file = shownName(problem.file);
  return problem.path === null
    ? `${file}: ${problem.message}`
    : `${file}: ${shownName(problem.path)}: ${problem.message}`;
}

/** A style of the folder that passed its checks, with its files (kept only when asked). */
export interface FolderPack {
  /** Its folder relative to the root; the empty text for the root of a style folder. */
  folder: string;
  pack: ValidatedStylePack;
  /** Its files by name inside the style (`style.json`, `images/frame.png`). */
  files: Map<string, Buffer>;
}

export interface FolderRead {
  kind: 'style' | 'look';
  root: string;
  problems: FolderProblem[];
  /** The styles that passed, by folder. */
  packs: Map<string, FolderPack>;
  /** `layout.json` of a look folder, when it is sound. */
  layout: LayoutFile | null;
  /** The bytes `layout.json` was read from, when it is sound (what a version of the look keeps of it). */
  layoutBytes: Buffer | null;
}

/** What a folder may hold, besides the styles. */
const FOLDER_LIMITS = Object.freeze({
  /** Files a style's folder may list while it is walked; more is refused without listing them. */
  walked: 10_000,
  /** How deep below a style's folder it is walked. */
  depth: 3,
  /** All the files of the styles of a look folder, together, bytes. */
  lookBytes: 2 * STYLE_PACK_LIMITS.unpackedBytes,
  /** `layout.json`, bytes. */
  layoutBytes: 256 * 1024,
  /** How many files with no place a look folder names one by one. */
  namedStray: 20,
});

const SHOWN_AT_ROOT = [GUIDE_FILE_NAME, VALUES_FILE_NAME, SCHEMA_FOLDER_NAME] as const;

/** What the folder of a style holds, listed before anything is read. */
interface Listed {
  entries: ArchiveEntry[];
  /** The names of the folders that are deeper than a style may go. */
  deep: Set<string>;
  /** Whether the walk stopped at the limit. */
  cut: boolean;
  /** One line for each file or folder met: its name, kind, size and times, in the order of the walk. */
  stamps: string[];
}

/** Whether a name is hidden (starts with a dot): version control and the like, never part of a style. */
function isHidden(name: string): boolean {
  return name.startsWith('.');
}

/** Files of a style, relative to its folder, as an archive lists them. Hidden names are left out. */
async function walk(folder: string, skip: readonly string[]): Promise<Listed> {
  const found: Listed = { entries: [], deep: new Set(), cut: false, stamps: [] };
  const visit = async (directory: string, prefix: string, depth: number): Promise<void> => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (found.cut) return;
      if (isHidden(entry.name)) continue;
      if (found.entries.length >= FOLDER_LIMITS.walked) {
        found.cut = true;
        return;
      }
      const name = `${prefix}${entry.name}`;
      if (prefix === '' && skip.includes(entry.name)) continue;
      const full = path.join(directory, entry.name);
      const info = await lstat(full);
      const stampKind = info.isDirectory()
        ? 'folder'
        : info.isFile()
          ? 'file'
          : info.isSymbolicLink()
            ? 'link'
            : 'other';
      found.stamps.push([name, stampKind, info.size, info.mtimeMs, info.ctimeMs].join('\0'));
      if (info.isDirectory()) {
        if (depth < FOLDER_LIMITS.depth) {
          await visit(full, `${name}/`, depth + 1);
        } else {
          found.deep.add(name);
          found.entries.push({ name, kind: 'other', size: 0, packedSize: 0 });
        }
        continue;
      }
      const kind = info.isFile() ? 'file' : info.isSymbolicLink() ? 'symlink' : 'other';
      found.entries.push({ name, kind, size: info.size, packedSize: info.size });
    }
  };
  await visit(folder, '', 0);
  return found;
}

/**
 * What the files of the style folder `root` are now, as text: the name, kind, size and times
 * (modified and changed) of each, so that two prints are alike when nothing in the folder was
 * written between them (the files that are listed are the ones {@link readStyleFolder} reads of a
 * style folder, and the same names are left out). Rejects when the folder cannot be listed.
 */
export async function fingerprintStyleFolder(root: string): Promise<string> {
  const listed = await walk(root, SHOWN_AT_ROOT);
  return `${listed.cut ? 'cut\n' : ''}${listed.stamps.sort().join('\n')}`;
}

/** Reads the whole of `file`, at most `limit` bytes (the size was checked; the file may have grown). */
async function readBounded(file: string, limit: number): Promise<Buffer | null> {
  const handle = await open(file, 'r');
  try {
    const buffer = Buffer.alloc(limit + 1);
    const { bytesRead } = await handle.read(buffer, 0, limit + 1, 0);
    return bytesRead > limit ? null : buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/** The file and the place of a style's problem: a JSON path of `style.json`, or a file of the style. */
function placed(prefix: string, error: StylePackError): FolderProblem {
  const named = error.path === '(file)' ? null : styleEntryKind(error.path);
  if (named !== null) {
    return { file: `${prefix}${error.path}`, path: null, message: error.message };
  }
  return {
    file: `${prefix}${STYLE_PACK_JSON_NAME}`,
    path: error.path === STYLE_PACK_JSON_NAME || error.path === '(file)' ? null : error.path,
    message: error.message,
  };
}

/** A style whose files were listed and found fit to read: what is read from it, and its place. */
interface Listing {
  name: string;
  prefix: string;
  folder: string;
  entries: ArchiveEntry[];
  placeless: ArchiveEntry[];
  /** Whether nothing is wrong with the listing that stops the files being read. */
  readable: boolean;
  /** How many problems there were before this style (a style with more is not kept). */
  before: number;
}

/**
 * Lists the style in `folder` and says what is wrong with the list: no `style.json`, files that
 * have no place, a file or the whole too large (all before any file is read, so that a folder of
 * large files costs no memory). `name` is its place in the root, '' for the root itself.
 */
async function listStyle(
  root: string,
  name: string,
  skip: readonly string[],
  problems: FolderProblem[],
): Promise<Listing> {
  const prefix = name === '' ? '' : `${name}/`;
  const folder = path.join(root, ...name.split('/').filter((part) => part !== ''));
  const listed = await walk(folder, skip);
  const before = problems.length;
  const { entries } = listed;
  if (!entries.some((entry) => entry.name === STYLE_PACK_JSON_NAME)) {
    problems.push({ file: `${prefix}${STYLE_PACK_JSON_NAME}`, path: null, message: 'is missing' });
  }
  // The places of the files are found first, so that every file with no place is listed.
  const placeless = entries.filter(
    (entry) => entry.kind !== 'file' || styleEntryKind(entry.name) === null,
  );
  for (const entry of placeless) {
    problems.push({
      file: `${prefix}${entry.name}`,
      path: null,
      message: listed.deep.has(entry.name)
        ? 'is a folder; a style has no folders other than images/ and fonts/, and none inside them'
        : entry.kind === 'file'
          ? 'has no place in a style pack'
          : 'is not a plain file',
    });
  }
  let readable = true;
  if (listed.cut) {
    problems.push({
      file: name === '' ? '.' : name,
      path: null,
      message: `has more than ${FOLDER_LIMITS.walked} files; a style has at most ${STYLE_PACK_LIMITS.entries}`,
    });
    readable = false;
  }
  // A file over its limit is one message, on the file; the rest is checked without it.
  const fit: ArchiveEntry[] = [];
  for (const entry of entries) {
    const kind = entry.kind === 'file' ? styleEntryKind(entry.name) : null;
    const limit = kind === null ? null : STYLE_ENTRY_LIMITS[kind];
    if (limit !== null && entry.size > limit) {
      problems.push({
        file: `${prefix}${entry.name}`,
        path: null,
        message: `is larger than ${limit} bytes`,
      });
      readable = false;
    } else {
      fit.push(entry);
    }
  }
  if (placeless.length === 0 && !listed.cut) {
    const archive = styleArchiveProblem(fit);
    if (archive !== null) {
      problems.push({ file: name === '' ? '.' : name, path: null, message: archive });
      readable = false;
    }
  }
  return { name, prefix, folder, entries, placeless, readable, before };
}

function jsonLimitOf(content: Buffer): number {
  try {
    return styleJsonLimit(packJsonValue(content));
  } catch {
    return STYLE_ENTRY_LIMITS.json;
  }
}

/** Reads and checks the files of a listed style; null when it has a problem. */
async function loadStyle(
  listing: Listing,
  keep: boolean,
  problems: FolderProblem[],
): Promise<FolderPack | null> {
  const { name, prefix, folder, entries, placeless, before } = listing;
  if (!listing.readable) return null;
  // The files that have a place are checked even when others have none, so that one run lists
  // every problem; a style with any problem is not kept.
  const files: PackFile[] = [];
  const contents = new Map<string, Buffer>();
  for (const entry of entries.filter((entry) => !placeless.includes(entry))) {
    const kind = styleEntryKind(entry.name)!;
    const content = await readBounded(
      path.join(folder, ...entry.name.split('/')),
      STYLE_ENTRY_LIMITS[kind],
    );
    if (content === null) {
      // The size was within the limit when the folder was listed.
      problems.push({
        file: `${prefix}${entry.name}`,
        path: null,
        message: 'changed while it was read',
      });
      continue;
    }
    const jsonLimit = kind === 'json' ? jsonLimitOf(content) : content.length;
    if (content.length > jsonLimit) {
      problems.push({
        file: `${prefix}${entry.name}`,
        path: null,
        message: `is larger than ${jsonLimit} bytes`,
      });
      return null;
    }
    files.push({ name: entry.name, content, head: content.subarray(0, 4) });
    contents.set(entry.name, content);
  }
  // Without style.json there is nothing to check the other files against; that is reported above.
  if (!files.some((file) => file.name === STYLE_PACK_JSON_NAME)) return null;
  const checked = await checkPackFiles(files, Number.MAX_SAFE_INTEGER);
  if (!checked.ok) {
    for (const error of checked.errors) problems.push(placed(prefix, error));
    return null;
  }
  const packed = packedBytesIfLarge(contents);
  if (packed !== null && packed > STYLE_PACK_LIMITS.zipBytes) {
    problems.push({
      file: prefix === '' ? '.' : prefix.slice(0, -1),
      path: null,
      message: tooLarge(packed),
    });
  }
  if (problems.length > before) return null;
  return { folder: name, pack: checked.pack, files: keep ? contents : new Map() };
}

/**
 * The text of the `layout.json` bytes `bytes`, as the reader takes it: UTF-8 without the byte
 * order mark an editor may put in front. The one place the text of a layout is made from its
 * bytes; the hash and what is written back stay the bytes. Throws for bytes that are not UTF-8.
 */
export function layoutText(bytes: Uint8Array): string {
  return utf8Strict.decode(bytes);
}

/** Whether `name` of `directory` is a plain folder (not a link to one). */
async function isFolder(directory: string, name: string): Promise<boolean> {
  try {
    return (await lstat(path.join(directory, name))).isDirectory();
  } catch {
    return false;
  }
}

async function readLayout(
  root: string,
  problems: FolderProblem[],
): Promise<{ layout: LayoutFile; bytes: Buffer } | null> {
  const file = path.join(root, LAYOUT_FILE_NAME);
  const info = await lstat(file);
  if (!info.isFile()) {
    problems.push({ file: LAYOUT_FILE_NAME, path: null, message: 'is not a plain file' });
    return null;
  }
  const content = await readBounded(file, FOLDER_LIMITS.layoutBytes);
  if (content === null) {
    problems.push({
      file: LAYOUT_FILE_NAME,
      path: null,
      message: `is larger than ${FOLDER_LIMITS.layoutBytes} bytes`,
    });
    return null;
  }
  let json: unknown;
  try {
    json = JSON.parse(layoutText(content));
  } catch {
    problems.push({ file: LAYOUT_FILE_NAME, path: null, message: 'is not valid JSON text' });
    return null;
  }
  const read = readLayoutFile(json);
  for (const problem of read.problems) {
    problems.push({ file: LAYOUT_FILE_NAME, path: problem.path, message: problem.message });
  }
  return read.layout === null ? null : { layout: read.layout, bytes: content };
}

/** The folders under `styles/` and `cards/` of a look folder, and `thumbnail`, as they are named. */
async function styleFolders(root: string, problems: FolderProblem[]): Promise<string[]> {
  const found: string[] = [];
  let strays = 0;
  for (const place of ['styles', 'cards']) {
    if (!(await isFolder(root, place))) continue;
    const names = allRoles()
      .map((role) => roleFolder(role))
      .filter((folder) => folder.startsWith(`${place}/`))
      .map((folder) => folder.slice(place.length + 1));
    for (const entry of await readdir(path.join(root, place), { withFileTypes: true })) {
      if (isHidden(entry.name)) continue;
      const name = `${place}/${entry.name}`;
      if (folderRole(name) === null) {
        strays += 1;
        if (strays <= FOLDER_LIMITS.namedStray) {
          problems.push({
            file: name,
            path: null,
            message: `has no place in a look folder; ${place}/ holds ${names.join(', ')}`,
          });
        }
      } else if (!entry.isDirectory()) {
        problems.push({ file: name, path: null, message: 'is not a folder' });
      } else {
        found.push(name);
      }
    }
  }
  if (strays > FOLDER_LIMITS.namedStray) {
    problems.push({
      file: '.',
      path: null,
      message: `and ${strays - FOLDER_LIMITS.namedStray} more files and folders have no place in a look folder`,
    });
  }
  if (await isFolder(root, 'thumbnail')) found.push('thumbnail');
  return found;
}

/** What the root of a look folder holds besides its styles. */
const LOOK_ROOT = [LAYOUT_FILE_NAME, ...SHOWN_AT_ROOT, 'styles', 'cards', 'thumbnail'];

/** Names at the root of a look folder that have no place there (a misspelt folder, a stray file). */
async function strayAtRoot(root: string, problems: FolderProblem[]): Promise<void> {
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (isHidden(entry.name) || LOOK_ROOT.includes(entry.name)) continue;
    problems.push({
      file: entry.name,
      path: null,
      message: `has no place in a look folder (it holds ${LOOK_ROOT.join(', ')})`,
    });
  }
}

/**
 * Reads and checks the folder `root`: a look folder when it has `layout.json`, else a style
 * folder (it must then have `style.json`). `keep` holds the files of the styles that passed.
 */
export async function readStyleFolder(root: string, keep: boolean): Promise<FolderRead> {
  const problems: FolderProblem[] = [];
  const packs = new Map<string, FolderPack>();
  const look = await lstat(path.join(root, LAYOUT_FILE_NAME)).then(
    () => true,
    () => false,
  );
  if (!look) {
    const listing = await listStyle(root, '', SHOWN_AT_ROOT, problems);
    const pack = await loadStyle(listing, keep, problems);
    if (pack !== null) packs.set('', pack);
    return { kind: 'style', root, problems, packs, layout: null, layoutBytes: null };
  }
  const layoutRead = await readLayout(root, problems);
  const layout = layoutRead?.layout ?? null;
  await strayAtRoot(root, problems);
  const folders = await styleFolders(root, problems);
  const listings: Listing[] = [];
  for (const name of folders) listings.push(await listStyle(root, name, [], problems));
  // Nothing is read when the files of the look together are more than a look may hold.
  const total = listings.reduce(
    (sum, listing) => sum + listing.entries.reduce((part, entry) => part + entry.size, 0),
    0,
  );
  const tooBig = total > FOLDER_LIMITS.lookBytes;
  if (tooBig) {
    problems.push({
      file: '.',
      path: null,
      message: `the files of the styles are larger than a look folder may hold (${FOLDER_LIMITS.lookBytes} bytes)`,
    });
  }
  const unsound = new Set<string>();
  for (const listing of listings) {
    const pack = tooBig ? null : await loadStyle(listing, keep, problems);
    if (pack === null) unsound.add(listing.name);
    else packs.set(listing.name, pack);
  }
  if (layout !== null) {
    const styles = new Map<string, FolderStyle>(
      [...packs].map(([folder, { pack }]) => [
        folder,
        { manifest: pack.manifest, needs: pack.needs, sha256: '0'.repeat(64) },
      ]),
    );
    for (const problem of checkFolderLayout(layout, styles, unsound)) {
      problems.push({ file: LAYOUT_FILE_NAME, path: problem.path, message: problem.message });
    }
  }
  return { kind: 'look', root, problems, packs, layout, layoutBytes: layoutRead?.bytes ?? null };
}
