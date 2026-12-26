import os from 'node:os';
import path from 'node:path';

const APP_DIR_NAME = 'osu-replay-director';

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
 * The library folder. `ORD_DATA_DIR`, when set to a non-empty value, replaces the whole path;
 * `XDG_DATA_HOME` and `LOCALAPPDATA` are used only when absolute. The result is always absolute;
 * the folder is not created.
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

const CACHE_DIR_ENV = 'ORD_CACHE_DIR';

export function isCacheDirFixed(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return Boolean(env[CACHE_DIR_ENV]);
}

/**
 * The cache folder, for what can be rebuilt at any time: deleting it only means a slower next
 * start. `ORD_CACHE_DIR` and `XDG_CACHE_HOME` work as their library counterparts in
 * {@link resolveDataDir}; the result is always absolute, the folder is not created.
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
  songs: string;
  skins: string;
  /** Imported replays: one `.osr` file each, and their index (see `model/replays.ts`). */
  replays: string;
  /** Media files the user added (images, videos, sounds), one file per content hash. */
  assets: string;
  /** Saved projects, one `.json` file per version. */
  projects: string;
  /** The website pictures projects keep, by the SHA-256 of their bytes. */
  websitePictures: string;
  layoutPresets: string;
  /**
   * The drafts of folders of styles that are being edited (see `style-packs/drafts.ts`): packs
   * kept by content, like the installed ones, but in the library because the projects that name
   * them are. The folder is made when the first draft is kept, never before.
   */
  styleDrafts: string;
  /**
   * Scratch space for imports in progress, inside the library so that moving a finished import
   * into place is a rename on one file system. `ORD_DATA_DIR` may point at a shared folder, so its
   * name is the application's own and only entries the application created there are removed.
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
