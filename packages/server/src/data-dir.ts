import os from 'node:os';
import path from 'node:path';

/** Folder name used under the platform's per-user application data folder. */
const APP_DIR_NAME = 'osu-replay-director';

/** Environment variable that overrides the library folder (used by tests). */
const DATA_DIR_ENV = 'ORD_DATA_DIR';

export interface DataDirOptions {
  env?: Readonly<Record<string, string | undefined>>;
  platform?: NodeJS.Platform;
  homedir?: string;
}

/** `%LOCALAPPDATA%`, or its usual place in the home folder when it is unset or not absolute. */
export function windowsLocalAppData(
  env: Readonly<Record<string, string | undefined>>,
  homedir: string,
): string {
  const localAppData = env.LOCALAPPDATA;
  return localAppData && path.win32.isAbsolute(localAppData)
    ? localAppData
    : path.win32.join(homedir, 'AppData', 'Local');
}

/**
 * The library folder where imported beatmap sets and skins are stored:
 *
 * - Windows: `%LOCALAPPDATA%\osu-replay-director\library`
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
    base = windowsLocalAppData(env, homedir);
  } else {
    const xdg = env.XDG_DATA_HOME;
    base = xdg && p.isAbsolute(xdg) ? xdg : p.join(homedir, '.local', 'share');
  }
  return p.join(base, APP_DIR_NAME, 'library');
}

/**
 * Whether `ORD_DATA_DIR` fixes the library folder (see {@link resolveDataDir}): it cannot be
 * moved then.
 */
export function isDataDirFixed(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return Boolean(env[DATA_DIR_ENV]);
}

/** Environment variable that overrides the cache folder (tests always set it). */
const CACHE_DIR_ENV = 'ORD_CACHE_DIR';

export function isCacheDirFixed(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return Boolean(env[CACHE_DIR_ENV]);
}

/**
 * The cache folder, for what can be rebuilt at any time (the indexes of the
 * local osu! installations); deleting it only means a slower next start:
 *
 * - Windows: `%LOCALAPPDATA%\osu-replay-director\cache`
 * - Linux and others: `$XDG_CACHE_HOME/osu-replay-director`
 *   (`~/.cache/...` when `XDG_CACHE_HOME` is unset or not absolute)
 *
 * `ORD_CACHE_DIR`, when set to a non-empty value, replaces the whole path.
 * The result is always absolute; the folder is not created.
 */
export function resolveCacheDir(options: DataDirOptions = {}): string {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const homedir = options.homedir ?? os.homedir();
  const p = platform === 'win32' ? path.win32 : path.posix;

  const override = env[CACHE_DIR_ENV];
  if (override) return p.resolve(override);

  if (platform === 'win32') return p.join(windowsLocalAppData(env, homedir), APP_DIR_NAME, 'cache');
  const xdg = env.XDG_CACHE_HOME;
  return p.join(xdg && p.isAbsolute(xdg) ? xdg : p.join(homedir, '.cache'), APP_DIR_NAME);
}

export interface DataPaths {
  root: string;
  /** One folder per imported beatmap set. */
  songs: string;
  /** One folder per imported skin. */
  skins: string;
  /** Imported replays: one `.osr` file each, and their index (see `model/replays.ts`). */
  replays: string;
  /** Media files the user added (images, videos, sounds), one file per content hash. */
  assets: string;
  /** Saved projects, one `.json` file per version. */
  projects: string;
  /** The website pictures projects keep, by the SHA-256 of their bytes. */
  websitePictures: string;
  /** Saved layout presets, one `.json` file each. */
  layoutPresets: string;
  /**
   * The drafts of folders of styles that are being edited (see `style-packs/drafts.ts`): packs
   * kept by content, like the installed ones, but in the library because the projects that name
   * them are. The folder is made when the first draft is kept, never before.
   */
  styleDrafts: string;
  /**
   * Scratch space for imports in progress. It lives inside the library folder
   * so that moving a finished import into place is a rename on one file system.
   * Its name is specific to this application because `ORD_DATA_DIR` may point
   * at a folder shared with other data; only entries this application created
   * there are ever removed (see `import/scratch.ts`).
   */
  scratch: string;
}

export function dataPaths(dataDir: string): DataPaths {
  return {
    root: dataDir,
    songs: path.join(dataDir, 'songs'),
    skins: path.join(dataDir, 'skins'),
    replays: path.join(dataDir, 'replays'),
    assets: path.join(dataDir, 'assets'),
    projects: path.join(dataDir, 'projects'),
    websitePictures: path.join(dataDir, 'website-pictures'),
    layoutPresets: path.join(dataDir, 'layout-presets'),
    styleDrafts: path.join(dataDir, 'style-drafts'),
    scratch: path.join(dataDir, '.ord-import-tmp'),
  };
}

/** The installed style packs: in the user's settings folder, not in the library (see `style-packs/service.ts`). */
export function stylesDir(settingsDir: string): string {
  return path.join(settingsDir, 'styles');
}
