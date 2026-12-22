import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ImportResult, LocalSourceStatus } from '@ord/core';
import type { Encryption } from '../src/osu-api/credentials.ts';
import { StylePackService, dataPaths, openLibrary } from '../src/index.ts';
import type { LocalSources } from '../src/installs/sources.ts';
import type { LibraryService } from '../src/index.ts';
import type { ImportLimits } from '../src/model/limits.ts';

export { makeZip } from '../../../test-support/archives.ts';
export { sampleOsuFile } from '../../../test-support/osu-file.ts';

/** Waits until no scan is queued or running, a quiet check included, and answers the statuses. */
export async function settled(sources: LocalSources): Promise<LocalSourceStatus[]> {
  await sources.idle();
  return sources.statuses();
}

/** A trash that keeps nothing. */
export const discard = (file: string): Promise<void> => rm(file);

/**
 * Creates a fresh temporary directory that holds one test's files. The path is
 * canonical (symlinks and Windows 8.3 short names resolved) because the code
 * under test reports canonical paths, and tests compare them with this root.
 */
export async function makeTempRoot(): Promise<string> {
  return realpath(await mkdtemp(path.join(os.tmpdir(), 'ord-server-test-')));
}

export function removeTempRoot(root: string): Promise<void> {
  // Retried: on Windows a file that was only just written or closed can still be held for a
  // moment (a scanner, an indexer), which makes the removal fail with EBUSY, EPERM or ENOTEMPTY.
  return rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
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
  options: { limits?: Partial<ImportLimits>; builtinSkins?: string; onChange?: () => void } = {},
): Promise<TestLibrary> {
  const logs: LogEntry[] = [];
  const library = await openLibrary({
    paths: dataPaths(dataDir),
    builtinSkins: options.builtinSkins ?? path.join(dataDir, '..', 'no-builtin-skins'),
    limits: options.limits ?? {},
    ...(options.onChange ? { onChange: options.onChange } : {}),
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

/** The id of a process that has already exited. */
export async function deadProcessId(): Promise<number> {
  const child = spawn(process.execPath, ['-e', ''], { windowsHide: true });
  await once(child, 'exit');
  return child.pid!;
}

/** A scratch work folder name as an import of the process `pid` would create it. */
export function workDirName(pid: number): string {
  return `ord-import-${pid}-${randomUUID()}`;
}

/** The name of a work folder left behind by an import whose process crashed. */
export async function crashedWorkDirName(): Promise<string> {
  return workDirName(await deadProcessId());
}

/**
 * Whether names in `dir` are case-sensitive (Linux, usually) rather than
 * case-insensitive (Windows, usually). Some tests need two names
 * that differ only in case.
 */
export async function isCaseSensitiveDir(dir: string): Promise<boolean> {
  const probe = await mkdtemp(path.join(dir, 'case-probe-'));
  try {
    await writeFile(path.join(probe, 'a'), '');
    await writeFile(path.join(probe, 'A'), '');
    return (await readdir(probe)).length === 2;
  } finally {
    await rm(probe, { recursive: true, force: true });
  }
}

/**
 * The first folder automatic detection tries for osu! stable under the home
 * folder `home`, on `platform`, when there is no registry entry and the
 * environment is empty: `%LOCALAPPDATA%\osu!` on Windows, `~/.local/share/osu!`
 * elsewhere.
 */
export function autoStableFolder(home: string, platform = process.platform): string {
  return platform === 'win32'
    ? path.win32.join(home, 'AppData', 'Local', 'osu!')
    : path.posix.join(home, '.local', 'share', 'osu!');
}

/**
 * lazer's default data folder under the home folder `home`, on `platform`,
 * when the environment is empty: `%APPDATA%\osu` on Windows,
 * `~/.local/share/osu` elsewhere.
 */
export function autoLazerFolder(home: string, platform = process.platform): string {
  if (platform === 'win32') return path.win32.join(home, 'AppData', 'Roaming', 'osu');
  return path.posix.join(home, '.local', 'share', 'osu');
}

/** The installed style packs of a test, kept in a `styles` folder of `root`. */
export function testStylePacks(root: string, onChange: () => void = () => {}): StylePackService {
  return new StylePackService({
    folder: () => path.join(root, 'styles'),
    onChange,
    warn: () => {},
  });
}

/** A system without a keychain: the osu! API cannot be set up. */
export const noKeychain: Encryption = {
  keychain: async () => ({ available: false, name: 'none' }),
  encrypt: async () => Buffer.alloc(0),
  decrypt: async () => ({ text: '', reEncrypt: false }),
};
