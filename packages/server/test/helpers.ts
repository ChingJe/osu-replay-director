import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ImportResult } from '@ord/core';
import { dataPaths, openLibrary } from '../src/index.ts';
import type { ImportLimits, LibraryService } from '../src/index.ts';

export { makeOsuFile, makeSilentWav, makeZip } from '../../../test-support/archives.ts';
export type { ZipEntry } from '../../../test-support/archives.ts';

/** Creates a fresh temporary directory that holds one test's files. */
export function makeTempRoot(): Promise<string> {
  return mkdtemp(path.join(os.tmpdir(), 'ord-server-test-'));
}

export function removeTempRoot(root: string): Promise<void> {
  return rm(root, { recursive: true, force: true });
}

export interface LogEntry {
  level: 'warn' | 'error';
  message: string;
  error: unknown;
}

export interface TestLibrary {
  library: LibraryService;
  logs: LogEntry[];
}

/** Opens the library stored in `dataDir`, collecting its log output instead of printing it. */
export async function openTestLibrary(
  dataDir: string,
  options: { limits?: Partial<ImportLimits>; builtinSkins?: string } = {},
): Promise<TestLibrary> {
  const logs: LogEntry[] = [];
  const library = await openLibrary({
    paths: dataPaths(dataDir),
    builtinSkins: options.builtinSkins ?? path.join(dataDir, '..', 'no-builtin-skins'),
    limits: options.limits ?? {},
    logger: {
      warn: (message, error) => logs.push({ level: 'warn', message, error }),
      error: (message, error) => logs.push({ level: 'error', message, error }),
    },
  });
  return { library, logs };
}

/**
 * Writes `content` to a fresh folder under `sourceRoot` as `fileName` and
 * imports it; returns the single import result.
 */
export async function importBytes(
  library: LibraryService,
  sourceRoot: string,
  fileName: string,
  content: Uint8Array,
): Promise<ImportResult> {
  const dir = await mkdtemp(path.join(sourceRoot, 'src-'));
  const filePath = path.join(dir, fileName);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, content);
  const results = await library.importPaths([filePath]);
  if (results.length !== 1) throw new Error(`expected one result, got ${results.length}`);
  return results[0]!;
}

/** The result shape without the source path, for compact assertions. */
export function outcome(result: ImportResult): unknown {
  return result.ok
    ? { ok: true, type: result.type, id: result.id }
    : { ok: false, code: result.error.code };
}

/** Lists every file and directory below `dir`, relative to it. */
export async function listTree(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true });
  return entries.map((entry) => entry.split(path.sep).join('/')).sort();
}
