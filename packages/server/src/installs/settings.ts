/**
 * The user's choices for the local osu! installations, kept in
 * `local-sources.json` (in the application's settings folder, which the
 * caller passes in): per installation, detect it automatically, use a folder
 * the user picked, or leave it alone.
 */

import path from 'node:path';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { isRecord } from '../fs/json-guards.ts';
import { keepDamaged, readOwnJson } from '../fs/own-json.ts';

/** The name of the settings file, in the application's settings folder. */
export const LOCAL_SOURCES_FILE = 'local-sources.json';

/** The settings file's format; a file of another version is taken for a damaged one. */
const SETTINGS_VERSION = 1;

export type SourceMode = 'auto' | 'manual' | 'off';

export interface StableSetting {
  mode: SourceMode;
  /**
   * The stable folder; always set when `mode` is `manual`. Read from only then, but kept in every
   * mode: nothing is ever written into it (see `osu-folders.ts`).
   */
  path?: string;
  /** The Songs folder, when it is not `<stable folder>/Songs`; read from and kept as `path`. */
  songsPath?: string | null;
}

export interface LazerSetting {
  mode: SourceMode;
  /** The lazer data folder; always set when `mode` is `manual`, read from and kept as stable's. */
  path?: string;
}

export interface LocalSourceSettings {
  stable: StableSetting;
  lazer: LazerSetting;
}

/** Detect both installations: what a missing or damaged settings file means. */
export function defaultLocalSourceSettings(): LocalSourceSettings {
  return { stable: { mode: 'auto' }, lazer: { mode: 'auto' } };
}

function isAbsolutePath(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && path.isAbsolute(value);
}

/** The mode and path of one installation's entry; null when they are malformed. */
function modeAndPath(value: unknown): { mode: SourceMode; path?: string } | null {
  if (!isRecord(value)) return null;
  const { mode } = value;
  if (mode !== 'auto' && mode !== 'off' && mode !== 'manual') return null;
  if (isAbsolutePath(value.path)) return { mode, path: value.path };
  return mode === 'manual' ? null : { mode };
}

function stableFromJson(value: unknown): StableSetting | null {
  const base = modeAndPath(value);
  if (base === null) return null;
  const songsPath = (value as Record<string, unknown>).songsPath;
  if (songsPath === undefined || songsPath === null) return base;
  if (isAbsolutePath(songsPath)) return { ...base, songsPath };
  return base.mode === 'manual' ? null : base;
}

/**
 * Checks parsed JSON; null when it is not settings of this version. Paths must be absolute in
 * this platform's terms, since a relative path would depend on the working directory.
 */
export function localSourceSettingsFromJson(value: unknown): LocalSourceSettings | null {
  if (!isRecord(value) || value.version !== SETTINGS_VERSION) return null;
  const stable = stableFromJson(value.stable);
  const lazer = modeAndPath(value.lazer);
  if (stable === null || lazer === null) return null;
  return { stable, lazer };
}

/**
 * Reads the settings file. A missing file gives {@link defaultLocalSourceSettings}, as does a
 * malformed one or one of another version, for which `onDamaged` is called. Throws when the file
 * is there and cannot be read (another program holds it).
 */
export async function readLocalSourceSettings(
  file: string,
  onDamaged: () => void = () => {},
): Promise<LocalSourceSettings> {
  const read = await readOwnJson(file, localSourceSettingsFromJson);
  if (read.state === 'ok') return read.value;
  if (read.state === 'damaged') onDamaged();
  return defaultLocalSourceSettings();
}

/**
 * Writes the settings file through a temporary file and a rename, so that a
 * crash never leaves half a file. What is written is the settings as
 * {@link localSourceSettingsFromJson} reads them, nothing else. A damaged file
 * is kept beside it (`.damaged`). Throws when the settings are malformed (for
 * example a manual mode without an absolute path), and when the file is there
 * and cannot be read.
 */
export async function writeLocalSourceSettings(
  file: string,
  settings: LocalSourceSettings,
): Promise<void> {
  const checked = localSourceSettingsFromJson({
    version: SETTINGS_VERSION,
    stable: settings.stable,
    lazer: settings.lazer,
  });
  if (checked === null) throw new Error('The local source settings are malformed.');
  const json = { version: SETTINGS_VERSION, stable: checked.stable, lazer: checked.lazer };
  await keepDamaged(file, localSourceSettingsFromJson);
  await writeFileAtomic(file, JSON.stringify(json, null, 2));
}
