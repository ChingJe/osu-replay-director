/**
 * Finding the local osu! stable and osu!lazer installations.
 *
 * Everything that depends on the machine (platform, environment, home folder,
 * file system, Windows registry) comes in through a {@link DetectHost}, so
 * that every platform's search can be tested anywhere.
 */

import { execFile } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { windowsLocalAppData } from '../data-dir.ts';
import { windowsSystemProgram } from '../fs/windows-system.ts';
import type { LazerSetting, LocalSourceSettings, StableSetting } from './settings.ts';

/** Test override of the stable folder; it takes precedence over the settings and detection. */
const STABLE_PATH_ENV = 'ORD_STABLE_PATH';
/** Test override of the lazer data folder; it takes precedence over the settings and detection. */
const LAZER_PATH_ENV = 'ORD_LAZER_PATH';

/**
 * Registry keys whose default value is the command that opens stable's files
 * (`"C:\...\osu!.exe" "%1"`). The first names stable's own file type; the
 * second is the one osu!lazer also looks at to find stable.
 */
export const STABLE_REGISTRY_KEYS = [
  'HKEY_CLASSES_ROOT\\osu!\\shell\\open\\command',
  'HKEY_CLASSES_ROOT\\osustable.File.osz\\Shell\\Open\\Command',
] as const;

const REGISTRY_TIMEOUT_MS = 5000;

/** What detection needs from the machine. */
export interface DetectHost {
  platform: NodeJS.Platform;
  env: Readonly<Record<string, string | undefined>>;
  homedir: string;
  /**
   * Whether `target` is a file, a folder or neither (also when it is missing). This and the other
   * questions throw when the answer cannot be told (see {@link forgiving}).
   */
  kind(target: string): Promise<'file' | 'directory' | null>;
  /** The text of a small file; null when it is missing. */
  readText(target: string): Promise<string | null>;
  /**
   * The output of `reg.exe query <key> /ve`; null when the key does not exist. Only called on
   * Windows.
   */
  queryRegistry(key: string): Promise<string | null>;
}

function runRegQuery(key: string): Promise<string | null> {
  return new Promise((resolve, reject) => {
    execFile(
      windowsSystemProgram('reg.exe'),
      ['query', key, '/ve'],
      { windowsHide: true, timeout: REGISTRY_TIMEOUT_MS },
      (error, stdout) => {
        if (error === null) resolve(stdout);
        // What reg.exe ends with for a key that is not there; anything else is no answer.
        else if (error.code === 1) resolve(null);
        else reject(error);
      },
    );
  });
}

/**
 * The real machine. Without `pathOverrides` (the packaged app), the test
 * overrides `ORD_STABLE_PATH` and `ORD_LAZER_PATH` are ignored.
 */
export function nodeDetectHost(options: { pathOverrides?: boolean } = {}): DetectHost {
  const env: Record<string, string | undefined> = { ...process.env };
  if (options.pathOverrides === false) {
    delete env[STABLE_PATH_ENV];
    delete env[LAZER_PATH_ENV];
  }
  return {
    platform: process.platform,
    env,
    homedir: os.homedir(),
    async kind(target) {
      try {
        const info = await stat(target);
        return info.isFile() ? 'file' : info.isDirectory() ? 'directory' : null;
      } catch (error) {
        return nullIfMissing(error);
      }
    },
    async readText(target) {
      try {
        return await readFile(target, 'utf-8');
      } catch (error) {
        return nullIfMissing(error);
      }
    },
    queryRegistry: runRegQuery,
  };
}

/** Null when `error` says that there is no such file; throws it otherwise. */
function nullIfMissing(error: unknown): null {
  const { code } = error as NodeJS.ErrnoException;
  if (code === 'ENOENT' || code === 'ENOTDIR') return null;
  throw error;
}

/** `host`, for finding what can be read: what cannot be told counts as not there. */
export function forgiving(host: DetectHost): DetectHost {
  return {
    ...host,
    kind: (target) => host.kind(target).catch(() => null),
    readText: (target) => host.readText(target).catch(() => null),
    queryRegistry: (key) => host.queryRegistry(key).catch(() => null),
  };
}

function pathOf(host: DetectHost): path.PlatformPath {
  return host.platform === 'win32' ? path.win32 : path.posix;
}

/** `%NAME%` references replaced by the environment's values (for `REG_EXPAND_SZ`). */
function expandEnvironment(value: string, env: DetectHost['env']): string {
  return value.replace(/%([^%]+)%/g, (whole, name: string) => {
    const found = Object.entries(env).find(([key]) => key.toUpperCase() === name.toUpperCase());
    return found?.[1] ?? whole;
  });
}

/**
 * The folder of the executable in the output of `reg.exe query <key> /ve`:
 * the value of the line with a string type, whose first quoted part (or,
 * unquoted, everything up to `.exe`) is the executable's path. Null when the
 * output has no such value. The value's name is not checked, because Windows
 * translates `(Default)`.
 */
export function folderFromRegistryOutput(
  output: string,
  env: DetectHost['env'] = {},
): string | null {
  for (const line of output.split(/\r?\n/)) {
    const match = /\s(REG_SZ|REG_EXPAND_SZ)\s+(.*)$/.exec(line);
    if (!match) continue;
    let value = match[2]!.trim();
    if (match[1] === 'REG_EXPAND_SZ') value = expandEnvironment(value, env);
    const executable = value.startsWith('"')
      ? value.slice(1, value.indexOf('"', 1) === -1 ? undefined : value.indexOf('"', 1))
      : /^(.*?\.exe)\b/i.exec(value)?.[1];
    if (!executable || !path.win32.isAbsolute(executable)) continue;
    return path.win32.dirname(executable);
  }
  return null;
}

/**
 * The `FullPath` of lazer's `storage.ini` (`Key = Value` lines; lines starting
 * with `#` are comments). Null when it is missing or empty, which means the
 * default folder.
 */
export function fullPathFromStorageIni(text: string): string | null {
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const equals = line.indexOf('=');
    if (equals === -1) continue;
    if (line.slice(0, equals).trim() !== 'FullPath') continue;
    const value = line.slice(equals + 1).trim();
    return value === '' ? null : value;
  }
  return null;
}

/** A stable folder is usable when it has `osu!.db` or a `Songs` folder. */
async function isStableFolder(host: DetectHost, folder: string): Promise<boolean> {
  const p = pathOf(host);
  const [db, songs] = await Promise.all([
    host.kind(p.join(folder, 'osu!.db')),
    host.kind(p.join(folder, 'Songs')),
  ]);
  return db === 'file' || songs === 'directory';
}

/** A lazer data folder is usable when it has `client.realm` and a `files` folder. */
async function isLazerFolder(host: DetectHost, folder: string): Promise<boolean> {
  const p = pathOf(host);
  const [realm, files] = await Promise.all([
    host.kind(p.join(folder, 'client.realm')),
    host.kind(p.join(folder, 'files')),
  ]);
  return realm === 'file' && files === 'directory';
}

/** The usable folder `folder`, absolute; null when it is not usable. */
async function usable(
  host: DetectHost,
  folder: string | undefined,
  check: (host: DetectHost, folder: string) => Promise<boolean>,
): Promise<string | null> {
  const p = pathOf(host);
  if (!folder || !p.isAbsolute(folder)) return null;
  const resolved = p.resolve(folder);
  return (await check(host, resolved)) ? resolved : null;
}

/** Where stable may be, in the order to try (registry first on Windows). */
async function stableCandidates(host: DetectHost): Promise<string[]> {
  const p = pathOf(host);
  const candidates: string[] = [];
  if (host.platform === 'win32') {
    for (const key of STABLE_REGISTRY_KEYS) {
      const output = await host.queryRegistry(key);
      const folder = output === null ? null : folderFromRegistryOutput(output, host.env);
      if (folder !== null) candidates.push(folder);
    }
    candidates.push(p.join(windowsLocalAppData(host.env, host.homedir), 'osu!'));
    return candidates;
  }
  candidates.push(p.join(host.homedir, '.local', 'share', 'osu!'), p.join(host.homedir, '.osu'));
  return candidates;
}

/** The folders of stable that may be links to another place. */
const STABLE_PARTS = ['Songs', 'Skins', 'Replays', 'Data'] as const;

/** An installation at `root`, stable or lazer, and the folders in it that hold osu!'s data. */
export function osuDataFolders(root: string): string[] {
  return [root, ...[...STABLE_PARTS, 'files'].map((part) => path.join(root, part))];
}

/** Every stable folder on the machine, whatever `setting` says of reading it, with its parts. */
async function stableFolders(
  setting: StableSetting,
  host: DetectHost,
  songsMissing?: () => void,
): Promise<string[]> {
  const p = pathOf(host);
  const override = host.env[STABLE_PATH_ENV];
  const roots = new Set<string>();
  for (const candidate of override
    ? [override]
    : [setting.path, ...(await stableCandidates(host))]) {
    const root = await usable(host, candidate, isStableFolder);
    if (root !== null) roots.add(root);
  }
  // The first is the one read, whose Songs folder the user can name.
  const [main] = roots;
  if (main !== undefined && !setting.songsPath && songsMissing !== undefined) {
    if ((await host.kind(p.join(main, 'Songs'))) !== 'directory') songsMissing();
  }
  return [
    ...[...roots].flatMap((root) => [root, ...STABLE_PARTS.map((part) => p.join(root, part))]),
    ...(setting.songsPath ? [setting.songsPath] : []),
  ];
}

/**
 * The stable folder to read, or null when there is none (or the setting is
 * `off`). `ORD_STABLE_PATH` wins over everything; a `manual` setting uses
 * its folder only; `auto` tries the registry (Windows), then the usual
 * folders. A folder counts when it has `osu!.db` or `Songs`. Wine prefixes
 * on Linux are not searched.
 */
export async function detectStable(
  setting: StableSetting,
  host: DetectHost,
): Promise<string | null> {
  const override = host.env[STABLE_PATH_ENV];
  if (override) return usable(host, override, isStableFolder);
  if (setting.mode === 'off') return null;
  if (setting.mode === 'manual') return usable(host, setting.path, isStableFolder);
  for (const candidate of await stableCandidates(host)) {
    const found = await usable(host, candidate, isStableFolder);
    if (found !== null) return found;
  }
  return null;
}

/** lazer's default data folder on the host's platform. */
function defaultLazerFolder(host: DetectHost): string {
  const p = pathOf(host);
  if (host.platform === 'win32') {
    const appData = host.env.APPDATA;
    const base =
      appData && p.isAbsolute(appData) ? appData : p.join(host.homedir, 'AppData', 'Roaming');
    return p.join(base, 'osu');
  }
  const xdg = host.env.XDG_DATA_HOME;
  return p.join(xdg && p.isAbsolute(xdg) ? xdg : p.join(host.homedir, '.local', 'share'), 'osu');
}

/** `folder`, or the folder its `storage.ini` moves the data to. */
async function followStorageIni(host: DetectHost, folder: string): Promise<string> {
  const text = await host.readText(pathOf(host).join(folder, 'storage.ini'));
  return (text === null ? null : fullPathFromStorageIni(text)) ?? folder;
}

/**
 * The lazer data folder to read, or null when there is none (or the setting
 * is `off`). `ORD_LAZER_PATH` wins over everything; otherwise the folder of
 * a `manual` setting or the platform's default folder, moved to where its
 * `storage.ini` says when it has one (lazer keeps `storage.ini` in the default
 * folder after the user moves the data). A folder counts when it has
 * `client.realm` and `files`. Portable installs and development builds are
 * not searched. Only `storage.ini` is read, never lazer's other settings.
 */
export async function detectLazer(setting: LazerSetting, host: DetectHost): Promise<string | null> {
  const override = host.env[LAZER_PATH_ENV];
  if (override) return usable(host, override, isLazerFolder);
  if (setting.mode === 'off') return null;
  let folder: string;
  if (setting.mode === 'manual') {
    if (!setting.path || !pathOf(host).isAbsolute(setting.path)) return null;
    folder = setting.path;
  } else {
    folder = defaultLazerFolder(host);
  }
  return usable(host, await followStorageIni(host, folder), isLazerFolder);
}

/**
 * Every lazer data folder on the machine, whatever `setting` says of reading it: also the folder
 * whose `storage.ini` says that the data is elsewhere, because lazer keeps its settings there.
 */
async function lazerFolders(setting: LazerSetting, host: DetectHost): Promise<string[]> {
  const p = pathOf(host);
  const override = host.env[LAZER_PATH_ENV];
  const folders = new Set<string>();
  for (const candidate of override ? [override] : [setting.path, defaultLazerFolder(host)]) {
    if (!candidate || !p.isAbsolute(candidate)) continue;
    const data = await followStorageIni(host, candidate);
    if (data !== candidate) folders.add(p.resolve(candidate));
    const root = await usable(host, data, isLazerFolder);
    if (root !== null) folders.add(root).add(p.join(root, 'files'));
  }
  return [...folders];
}

/**
 * The folders of every installation of osu! found on the machine: those of the settings and those
 * detection finds, also when `settings` turns the source off or names another folder.
 * `songsMissing` is called when stable keeps its Songs in a folder that is not named.
 */
export async function allOsuFolders(
  settings: LocalSourceSettings,
  host: DetectHost,
  songsMissing?: () => void,
): Promise<string[]> {
  const [stable, lazer] = await Promise.all([
    stableFolders(settings.stable, host, songsMissing),
    lazerFolders(settings.lazer, host),
  ]);
  return [...stable, ...lazer];
}

/**
 * Whether `folder` holds an installation of osu!, known or not: two of stable's database, its
 * program and its `Songs` (a backup or a new installation lacks one of them), or a lazer data
 * folder. One alone says nothing: the application's own library has a `songs` folder.
 */
export async function looksLikeOsu(host: DetectHost, folder: string): Promise<boolean> {
  const p = pathOf(host);
  const [db, program, songs, lazer] = await Promise.all([
    host.kind(p.join(folder, 'osu!.db')),
    host.kind(p.join(folder, 'osu!.exe')),
    host.kind(p.join(folder, 'Songs')),
    isLazerFolder(host, folder),
  ]);
  const parts = [db === 'file', program === 'file', songs === 'directory'];
  return lazer || parts.filter(Boolean).length >= 2;
}
