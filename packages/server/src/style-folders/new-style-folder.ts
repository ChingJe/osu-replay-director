/**
 * Making a new folder of one style: what the person starts from (a built-in style, an installed
 * one or a draft), and writing it. The command line (`--style-new`) and the studio share the
 * writing and the check that follows it, so a folder either makes starts out sound or says why.
 *
 * The texts that explain the folder (the guide, the schemas) are core's `newFolder`, passed in
 * by whoever asks (the main process loads them only when a folder is made); the style itself
 * comes from the built-in style's text, or, for an installed pack or a draft, from its manifest,
 * which is written under the `mine` namespace with `(copy)` after its name, and its pictures and
 * fonts, copied from where the pack is kept.
 */

import { copyFile, mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  BUILTIN_PACKS,
  STYLE_PACK_JSON_NAME,
  STYLE_PACK_LIMITS,
  defaultStyleId,
  styleEntryKind,
} from '@ord/core';
import type { StyledType, StylePackManifest } from '@ord/core';
import { OrdError } from '../errors.ts';
import type { FolderProblem } from '../style-packs/folder.ts';
import { checkStyleTarget } from './style-check.ts';

/** The files of a new folder made from a built-in look or style (core's `newFolder`), or why it cannot be. */
export type StarterFolder =
  { kind: 'look' | 'style'; files: Map<string, string>; unheld: string[] } | { error: string };

/** What a person can start a folder from, besides the built-in styles. */
export interface StarterSource {
  /** Core's `newFolder`. */
  newFolder(from: string): StarterFolder;
  /** The installed pack or draft with the id `id`, and where its files are; null when there is none. */
  find(id: string): Promise<{ manifest: StylePackManifest; directory: string } | null>;
}

/** What a new folder holds. */
export interface PreparedFolder {
  /** The type of the style it holds. */
  type: StyledType;
  /** Text files by path (forward slashes). */
  files: Map<string, string>;
  /** Files copied from where an installed pack is kept: by path in the folder, the file to copy. */
  copies: Map<string, string>;
  /** What of a look the folder could not hold (only for a look, which the command line makes). */
  unheld: string[];
}

/** The namespace of the styles written into a new folder (see core's `newFolder`). */
const OWN_NAMESPACE = 'mine';

/** The name a style made from the one called `name` starts with, kept within the length a name may have. */
function copyName(name: string): string {
  const suffix = ' (copy)';
  return `${name.slice(0, STYLE_PACK_LIMITS.nameChars - suffix.length).trimEnd()}${suffix}`;
}

/** The type of the style in a built-in style's `style.json`. */
function typeOf(files: Map<string, string>): StyledType {
  return (JSON.parse(files.get(STYLE_PACK_JSON_NAME) ?? '{}') as { type: StyledType }).type;
}

/** The files a style pack has to be copied from `directory` into a new folder: pictures, fonts, licence, preview. */
async function packFiles(directory: string): Promise<Map<string, string>> {
  const copies = new Map<string, string>();
  const consider = (name: string): void => {
    if (name !== STYLE_PACK_JSON_NAME && styleEntryKind(name) !== null) {
      copies.set(name, path.join(directory, ...name.split('/')));
    }
  };
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.isFile()) consider(entry.name);
    else if (entry.isDirectory() && (entry.name === 'images' || entry.name === 'fonts')) {
      for (const inner of await readdir(path.join(directory, entry.name))) {
        consider(`${entry.name}/${inner}`);
      }
    }
  }
  return copies;
}

/**
 * What a folder started from the style `from` holds: BAD_REQUEST, with the reason, when `from` is
 * not a style a folder can start from (a look, a style that is no pack, a style that is not there).
 */
export async function prepareStyleFolder(
  from: string,
  source: StarterSource,
): Promise<PreparedFolder> {
  if (from.startsWith('builtin:')) {
    const made = source.newFolder(from);
    if ('error' in made) throw new OrdError('BAD_REQUEST', made.error);
    if (made.kind !== 'style') throw new OrdError('BAD_REQUEST', 'That is not a style.');
    return { type: typeOf(made.files), files: made.files, copies: new Map(), unheld: [] };
  }
  const found = await source.find(from);
  if (found === null) throw new OrdError('BAD_REQUEST', 'That style is not installed.');
  const { manifest } = found;
  // The text that explains the folder does not depend on the style: any built-in pack will do.
  const guide = [defaultStyleId(manifest.type), BUILTIN_PACKS[0]!.manifest.id]
    .map((id) => source.newFolder(id))
    .find((made) => !('error' in made));
  if (guide === undefined || 'error' in guide) {
    throw new OrdError('BAD_REQUEST', 'A folder cannot be made from that style.');
  }
  const files = new Map(guide.files);
  const own: Record<string, unknown> = { ...manifest };
  const schema = (JSON.parse(files.get(STYLE_PACK_JSON_NAME) ?? '{}') as { $schema?: string })
    .$schema;
  delete own.$schema;
  own.id = manifest.id.replace(/^[^:]+:/, `${OWN_NAMESPACE}:`);
  own.name = copyName(manifest.name);
  files.set(
    STYLE_PACK_JSON_NAME,
    `${JSON.stringify(schema === undefined ? own : { $schema: schema, ...own }, null, 2)}\n`,
  );
  return { type: manifest.type, files, copies: await packFiles(found.directory), unheld: [] };
}

/** Whether `folder` does not exist or is an empty folder. */
export async function isFreeFolder(folder: string): Promise<boolean> {
  try {
    return (await readdir(folder)).length === 0;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return true;
    if ((error as NodeJS.ErrnoException).code === 'ENOTDIR') return false;
    throw error;
  }
}

/** What writing a new folder gave. */
export interface WrittenFolder {
  /** The paths written, sorted. */
  files: string[];
  /** What the check of the new folder found; a folder that starts out unsound is a bug. */
  problems: FolderProblem[];
}

/**
 * Writes the folder `target` (made when it is not there; BAD_REQUEST when it holds anything) and
 * checks what was written with the checks of `--style-check`.
 */
export async function writeStyleFolder(
  target: string,
  prepared: Pick<PreparedFolder, 'files' | 'copies'>,
): Promise<WrittenFolder> {
  if (!(await isFreeFolder(target))) {
    throw new OrdError(
      'BAD_REQUEST',
      'That folder is not free: choose a folder that is new or empty.',
    );
  }
  for (const [name, text] of prepared.files) {
    const place = path.join(target, ...name.split('/'));
    await mkdir(path.dirname(place), { recursive: true });
    await writeFile(place, text);
  }
  for (const [name, source] of prepared.copies) {
    const place = path.join(target, ...name.split('/'));
    await mkdir(path.dirname(place), { recursive: true });
    await copyFile(source, place);
  }
  const check = await checkStyleTarget(target);
  return {
    files: [...prepared.files.keys(), ...prepared.copies.keys()].sort(),
    problems: check.problems,
  };
}
