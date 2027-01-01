/**
 * Checking what a person made, without installing it: a folder of styles, a `.ordstyle` file or a
 * `.ordlayout` file. The checks are the installer's (`readStylePackArchive`, the layout preset
 * reader, `readStyleFolder`), so what is refused here is refused there, in the same words; every
 * problem is listed, each with its file. Nothing is written to the library, the settings or the
 * folder checked (the files of a `.ordstyle` or `.ordlayout` are unpacked to a temporary folder
 * that is removed).
 */

import type { Stats } from 'node:fs';
import { mkdir, mkdtemp, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  allRoles,
  layoutWarnings,
  presetToLookFolder,
  roleFolder,
  type FolderStyleChoice,
  type LayoutFile,
} from '@ord/core/style-folders';
import type { LayoutPreset, StylePackManifest } from '@ord/core';
import { OrdError } from '../errors.ts';
import { readLayoutPresetArchive } from '../layout-presets/archive.ts';
import { readStylePackArchive } from '../style-packs/archive.ts';
import { readStyleFolder } from '../style-packs/folder.ts';
import type { FolderPack, FolderProblem, FolderRead } from '../style-packs/folder.ts';

/** A style that passed, as the report lists it. */
export interface CheckedStyle {
  /** Where it is (its folder, or the file). */
  where: string;
  id: string;
  type: string;
  name: string;
  version: string;
}

export interface StyleCheck {
  kind: 'style folder' | 'look folder' | 'style file' | 'layout file';
  problems: FolderProblem[];
  styles: CheckedStyle[];
  /**
   * What is not refused but is likely a mistake (a look folder named as a built-in look is), in
   * the form of a problem; only a folder is warned of.
   */
  warnings?: FolderProblem[];
  /**
   * The folder read, for the commands that go on to use it: a folder as it is, a `.ordstyle` as a
   * folder of one style, a `.ordlayout` as a look folder (only when its files are asked for).
   */
  folder?: FolderRead;
}

/** The report's line for a style that passed; the one place it is made. */
function checkedStyle(where: string, manifest: StylePackManifest): CheckedStyle {
  return {
    where,
    id: manifest.id,
    type: manifest.type,
    name: manifest.name,
    version: manifest.version,
  };
}

const summary = (where: string, pack: FolderPack): CheckedStyle =>
  checkedStyle(where, pack.pack.manifest);

const MISSING = 'There is no such file or folder.';

/** What the check warns of in a folder: the warnings of its `layout.json`, when it has a sound one. */
function folderWarnings(folder: FolderRead): FolderProblem[] {
  if (folder.layout === null) return [];
  return layoutWarnings(folder.layout).map((warning) => ({ file: 'layout.json', ...warning }));
}

/** What `target` is, or NOT_FOUND. */
async function kindOf(target: string): Promise<'folder' | 'style' | 'layout'> {
  let info: Stats;
  try {
    info = await stat(target);
  } catch {
    throw new OrdError('NOT_FOUND', MISSING);
  }
  if (info.isDirectory()) return 'folder';
  const lower = target.toLowerCase();
  if (lower.endsWith('.ordstyle')) return 'style';
  if (lower.endsWith('.ordlayout')) return 'layout';
  throw new OrdError('BAD_REQUEST', 'Give a folder, a .ordstyle file or a .ordlayout file.');
}

/** The problems of an archive's errors, put on `file`. */
function archiveProblems(
  file: string,
  errors: readonly { path: string; message: string }[],
): FolderProblem[] {
  return errors.map((error) => ({
    file,
    path: error.path === '(file)' ? null : error.path,
    message: error.message,
  }));
}

/** Every problem of `target`, and the styles that passed. NOT_FOUND or BAD_REQUEST for a target that is none. */
export async function checkStyleTarget(target: string, keepFiles = false): Promise<StyleCheck> {
  const kind = await kindOf(target);
  if (kind === 'folder') {
    const folder = await readStyleFolder(target, keepFiles);
    return {
      kind: folder.kind === 'look' ? 'look folder' : 'style folder',
      problems: folder.problems,
      styles: [...folder.packs].map(([where, pack]) => summary(where === '' ? '.' : where, pack)),
      warnings: folderWarnings(folder),
      folder,
    };
  }
  return kind === 'style' ? checkStyleFile(target, keepFiles) : checkLayoutFile(target, keepFiles);
}

/** A `.ordstyle` file; with its files wanted it is unpacked to a temporary folder and read as a folder of one style. */
async function checkStyleFile(target: string, keepFiles: boolean): Promise<StyleCheck> {
  const file = path.basename(target);
  const scratch = keepFiles ? await mkdtemp(path.join(os.tmpdir(), 'ord-style-check-')) : null;
  try {
    const read = await readStylePackArchive(target, scratch, Number.MAX_SAFE_INTEGER);
    if (!read.ok) {
      return { kind: 'style file', problems: archiveProblems(file, read.errors), styles: [] };
    }
    if (scratch === null) {
      return {
        kind: 'style file',
        problems: [],
        styles: [checkedStyle(file, read.pack.manifest)],
      };
    }
    const folder = await readStyleFolder(scratch, true);
    return {
      kind: 'style file',
      problems: folder.problems.map((problem) => ({ ...problem, file })),
      styles: [...folder.packs].map(([, pack]) => summary(file, pack)),
      folder,
    };
  } finally {
    if (scratch !== null) await rm(scratch, { recursive: true, force: true });
  }
}

/** The element, card or thumbnail choices of `layout` that name a style, with the folder each has. */
function choicesOf(layout: LayoutFile): { folder: string; choice: FolderStyleChoice }[] {
  const found: { folder: string; choice: FolderStyleChoice }[] = [];
  for (const role of allRoles()) {
    const choice =
      role.kind === 'element'
        ? layout.elements[role.type]
        : role.kind === 'card'
          ? layout.cards[role.scene]
          : layout.thumbnail;
    if (choice !== undefined) found.push({ folder: roleFolder(role), choice });
  }
  return found;
}

/**
 * A `.ordlayout` file: its preset and each style file in it are checked; with the files wanted
 * the preset is also given as a look folder (the styles it carries put where its elements are).
 */
async function checkLayoutFile(target: string, keepFiles: boolean): Promise<StyleCheck> {
  const file = path.basename(target);
  const scratch = await mkdtemp(path.join(os.tmpdir(), 'ord-style-check-'));
  const unpacked: { id: string; file: string }[] = [];
  try {
    let preset: LayoutPreset;
    try {
      preset = await readLayoutPresetArchive(target, undefined, undefined, (pack) => {
        const place = path.join(scratch, `${pack.sha256}.ordstyle`);
        unpacked.push({ id: pack.id, file: place });
        return place;
      });
    } catch (error) {
      if (error instanceof OrdError && error.code === 'INVALID_ARCHIVE') {
        return {
          kind: 'layout file',
          problems: [{ file, path: null, message: error.message }],
          styles: [],
        };
      }
      throw error;
    }
    if (preset.plays === 2) {
      const message =
        'This layout preset is for videos of two plays, and a style folder is for one play.';
      return { kind: 'layout file', problems: [{ file, path: null, message }], styles: [] };
    }
    const problems: FolderProblem[] = [];
    const styles: CheckedStyle[] = [];
    const held = new Map<string, FolderPack>();
    for (const { id, file: place } of unpacked) {
      const inside = `styles/${path.basename(place)}`;
      const staged = keepFiles ? path.join(scratch, `${path.basename(place)}.files`) : null;
      if (staged !== null) await mkdir(staged);
      const read = await readStylePackArchive(place, staged, Number.MAX_SAFE_INTEGER);
      if (!read.ok) {
        problems.push(...archiveProblems(`${file}: ${inside}`, read.errors));
        continue;
      }
      styles.push(checkedStyle(inside, read.pack.manifest));
      if (staged !== null) {
        const folder = await readStyleFolder(staged, true);
        const pack = folder.packs.get('');
        if (pack !== undefined) held.set(id, pack);
      }
    }
    if (!keepFiles) return { kind: 'layout file', problems, styles };
    const { layout } = presetToLookFolder(preset);
    const packs = new Map<string, FolderPack>();
    for (const { folder, choice } of choicesOf(layout)) {
      const pack = choice.style === undefined ? undefined : held.get(choice.style);
      if (pack === undefined) continue;
      choice.style = 'folder';
      packs.set(folder, { ...pack, folder });
    }
    return {
      kind: 'layout file',
      problems,
      styles,
      folder: { kind: 'look', root: target, problems, packs, layout, layoutBytes: null },
    };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
