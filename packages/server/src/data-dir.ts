import { mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/** Folder name used under the platform's per-user application data folder. */
export const APP_DIR_NAME = 'osu-replay-director';

/** Environment variable that overrides the library folder (used by tests). */
export const DATA_DIR_ENV = 'ORD_DATA_DIR';

export interface DataDirOptions {
  env?: Readonly<Record<string, string | undefined>>;
  platform?: NodeJS.Platform;
  homedir?: string;
}

/**
 * The library folder where imported beatmap sets and skins are stored:
 *
 * - Windows: `%LOCALAPPDATA%\osu-replay-director\library`
 * - macOS: `~/Library/Application Support/osu-replay-director/library`
 * - Linux and others: `$XDG_DATA_HOME/osu-replay-director/library`
 *   (`~/.local/share/...` when `XDG_DATA_HOME` is unset or not absolute)
 *
 * `ORD_DATA_DIR`, when set to a non-empty value, replaces the whole path.
 * The result is always absolute; the folder is not created.
 */
export function resolveDataDir(options: DataDirOptions = {}): string {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const homedir = options.homedir ?? os.homedir();
  const p = platform === 'win32' ? path.win32 : path.posix;

  const override = env[DATA_DIR_ENV];
  if (override) return p.resolve(override);

  let base: string;
  if (platform === 'win32') {
    const localAppData = env.LOCALAPPDATA;
    base =
      localAppData && p.isAbsolute(localAppData)
        ? localAppData
        : p.join(homedir, 'AppData', 'Local');
  } else if (platform === 'darwin') {
    base = p.join(homedir, 'Library', 'Application Support');
  } else {
    const xdg = env.XDG_DATA_HOME;
    base = xdg && p.isAbsolute(xdg) ? xdg : p.join(homedir, '.local', 'share');
  }
  return p.join(base, APP_DIR_NAME, 'library');
}

export interface DataPaths {
  root: string;
  /** One folder per imported beatmap set. */
  songs: string;
  /** One folder per imported skin. */
  skins: string;
  /**
   * Scratch space for imports in progress. It lives inside the library folder
   * so that moving a finished import into place is a rename on one file system.
   */
  tmp: string;
}

export function dataPaths(dataDir: string): DataPaths {
  return {
    root: dataDir,
    songs: path.join(dataDir, 'songs'),
    skins: path.join(dataDir, 'skins'),
    tmp: path.join(dataDir, 'tmp'),
  };
}

/** Creates the library folder and its sub-folders when missing. */
export async function ensureDataDirs(paths: DataPaths): Promise<void> {
  await mkdir(paths.songs, { recursive: true });
  await mkdir(paths.skins, { recursive: true });
  await mkdir(paths.tmp, { recursive: true });
}
