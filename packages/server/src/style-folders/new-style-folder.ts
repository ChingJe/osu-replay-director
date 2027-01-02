/**
 * Making a new folder of one style: what the person starts from (a built-in style, an installed
 * one or a draft), and writing it. The command line (`--style-new`) and the studio share the
 * writing and the check that follows it, so a folder either makes starts out sound or says why.
 *
 * The texts that explain the folder (the guide, the schemas) are core's `newFolder`, passed in
 * by whoever asks (the main process loads them only when a folder is made); the style itself
 * comes from the built-in style's text and its pictures, or, for an installed pack or a draft,
 * from its manifest, which is written under the `mine` namespace with `(copy)` after its name, and
 * its pictures and fonts, copied from where the pack is kept.
 */

import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, rmdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  BUILTIN_PACKS,
  STYLE_PACK_JSON_NAME,
  copiedStyleName,
  defaultStyleId,
  styleEntryKind,
} from '@ord/core';
import type { LayoutPreset, StyledType, StylePackManifest } from '@ord/core';
import { BUILTIN_STYLES } from '@ord/core';
import { styleIdsByRole, styleJsonText } from '@ord/core/style-folders';
import type { FolderStyle } from '@ord/core/style-folders';
import { OrdError } from '../errors.ts';
import { packFileNames } from '../style-packs/pack-walk.ts';
import type { FolderProblem } from '../style-packs/folder.ts';
import { checkStyleTarget } from './style-check.ts';

/** The files of a new folder made from a built-in look or style (core's `newFolder`), or why it cannot be. */
export type StarterFolder =
  | {
      kind: 'look' | 'style';
      files: Map<string, string>;
      /** By path in the folder, the file below the folder of the built-in styles' pictures. */
      pictures: Map<string, string>;
      unheld: string[];
    }
  | { error: string };

/** What a person can start a folder from, besides the built-in styles. */
export interface StarterSource {
  /** Core's `newFolder`. */
  newFolder(from: string): StarterFolder;
  /** The folder of the built-in styles' pictures. */
  builtinStyles: string;
  /** The installed pack or draft with the id `id`, and where its files are; null when there is none. */
  find(id: string): Promise<{ manifest: StylePackManifest; directory: string } | null>;
}

/** The files of a new look folder made from a layout preset (core's `newFolderFromPreset`), and what it needs of installed styles. */
export interface StarterLookFolder {
  files: Map<string, string>;
  /** By path in the folder, the file below the folder of the built-in styles' pictures. */
  pictures: Map<string, string>;
  unheld: string[];
  /** The folders (`styles/combo`) whose style an installed pack or a draft gave: the pack's id by folder. */
  copied: Map<string, string>;
}

/** The pictures a new folder needs of built-in styles, as the files to copy. */
export function builtinCopies(
  pictures: ReadonlyMap<string, string>,
  builtinStyles: string,
): Map<string, string> {
  return new Map(
    [...pictures].map(([name, file]) => [name, path.join(builtinStyles, ...file.split('/'))]),
  );
}

/** What a look folder can be started from. */
export interface LookStarterSource {
  /** Core's `newFolderFromPreset`: `external` gives the style of an installed pack or a draft. */
  newLook(
    preset: LayoutPreset,
    external: (styleId: string) => FolderStyle | undefined,
  ): StarterLookFolder;
  /** The folder of the built-in styles' pictures. */
  builtinStyles: string;
  /** The installed pack or draft with the id `id`, and where its files are; null when there is none. */
  find(id: string): Promise<{
    manifest: StylePackManifest;
    needs: FolderStyle['needs'];
    sha256: string;
    directory: string;
  } | null>;
}

/** What a new look folder holds. */
export interface PreparedLook {
  files: Map<string, string>;
  copies: Map<string, string>;
  /** What of the layout preset the folder cannot hold, one sentence each. */
  unheld: string[];
}

/**
 * What a look folder started from the layout preset `preset` holds: a folder for each style that
 * is an installed pack or a draft (its pictures and fonts copied from where it is kept), the
 * built-in packs written out, and what could not be held (see core's `newFolderFromPreset`).
 */
export async function prepareLookFolder(
  preset: LayoutPreset,
  source: LookStarterSource,
): Promise<PreparedLook> {
  const found = new Map<string, Awaited<ReturnType<LookStarterSource['find']>>>();
  for (const id of new Set(styleIdsByRole(preset).values())) {
    if (BUILTIN_STYLES.get(id) !== undefined) continue;
    found.set(id, await source.find(id));
  }
  const made = source.newLook(preset, (id) => {
    const own = found.get(id);
    return own == null
      ? undefined
      : { manifest: own.manifest, needs: own.needs, sha256: own.sha256 };
  });
  const copies = builtinCopies(made.pictures, source.builtinStyles);
  for (const [folder, id] of made.copied) {
    const own = found.get(id);
    if (own == null) continue;
    for (const [name, file] of await packFiles(own.directory))
      copies.set(`${folder}/${name}`, file);
  }
  return { files: made.files, copies, unheld: made.unheld };
}

/** What a new folder holds. */
export interface PreparedFolder {
  /** The type of the style it holds. */
  type: StyledType;
  /** Text files by path (forward slashes). */
  files: Map<string, string>;
  /** Files copied from where a style is kept: by path in the folder, the file to copy. */
  copies: Map<string, string>;
  /** What of a look the folder could not hold (only for a look, which the command line makes). */
  unheld: string[];
}

/** The namespace of the styles written into a new folder (see core's `newFolder`). */
const OWN_NAMESPACE = 'mine';

/** The type of the style in a built-in style's `style.json`. */
function typeOf(files: Map<string, string>): StyledType {
  return (JSON.parse(files.get(STYLE_PACK_JSON_NAME) ?? '{}') as { type: StyledType }).type;
}

/** The files a style pack has to be copied from `directory` into a new folder: pictures, fonts, licence, preview. */
async function packFiles(directory: string): Promise<Map<string, string>> {
  const copies = new Map<string, string>();
  for (const name of await packFileNames(directory)) {
    if (name !== STYLE_PACK_JSON_NAME && styleEntryKind(name) !== null) {
      copies.set(name, path.join(directory, ...name.split('/')));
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
    const copies = builtinCopies(made.pictures, source.builtinStyles);
    return { type: typeOf(made.files), files: made.files, copies, unheld: [] };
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
  own.name = copiedStyleName(manifest.name);
  files.set(
    STYLE_PACK_JSON_NAME,
    styleJsonText(schema === undefined ? own : { $schema: schema, ...own }),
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

/** What a new folder was given so far, to take it back when the rest cannot be written. */
class Begun {
  readonly #files: string[] = [];
  readonly #folders: string[] = [];

  async write(place: string, data: string | Uint8Array): Promise<void> {
    await this.#folder(path.dirname(place));
    try {
      await writeFile(place, data, { flag: 'wx' });
    } catch (error) {
      // A file that came to be there since is another program's; any other failure can leave a part.
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') this.#files.push(place);
      throw error;
    }
    this.#files.push(place);
  }

  async #folder(folder: string): Promise<void> {
    const missing: string[] = [];
    for (let at = folder; at !== path.dirname(at) && !existsSync(at); at = path.dirname(at)) {
      missing.push(at);
    }
    this.#folders.push(...missing.reverse());
    await mkdir(folder, { recursive: true });
  }

  /** Only what was made here, and a folder only when nothing else is in it. */
  async takeBack(): Promise<void> {
    for (const file of this.#files) await rm(file, { force: true }).catch(() => {});
    for (const folder of this.#folders.reverse()) await rmdir(folder).catch(() => {});
  }
}

/** A file of the style to copy; its bytes only, not that it may be read only. */
async function styleFile(name: string, source: string): Promise<Uint8Array> {
  try {
    return await readFile(source);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    throw new OrdError(
      'NOT_FOUND',
      `A file of the style is missing (${name}): install the application, or the style, again.`,
      error,
    );
  }
}

/**
 * Writes the folder `target` (made when it is not there; BAD_REQUEST when it holds anything) and
 * checks what was written with the checks of `--style-check`. When a file cannot be written the
 * folder is left as it was.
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
  const begun = new Begun();
  const placeOf = (name: string): string => path.resolve(target, ...name.split('/'));
  try {
    for (const [name, text] of prepared.files) await begun.write(placeOf(name), text);
    for (const [name, source] of prepared.copies) {
      await begun.write(placeOf(name), await styleFile(name, source));
    }
  } catch (error) {
    await begun.takeBack();
    throw error;
  }
  const check = await checkStyleTarget(target);
  return {
    files: [...prepared.files.keys(), ...prepared.copies.keys()].sort(),
    problems: check.problems,
  };
}
