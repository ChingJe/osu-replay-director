/**
 * The user's choices for the local osu! installations, kept in
 * `local-sources.json` (in the application's settings folder, which the
 * caller passes in): per installation, detect it automatically, use a folder
 * the user picked, or leave it alone.
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { isRecord } from '../fs/json-guards.ts';

/** The name of the settings file, in the application's settings folder. */
export const LOCAL_SOURCES_FILE = 'local-sources.json';

/** The settings file's format; a file of another version is ignored. */
const SETTINGS_VERSION = 1;

export type SourceMode = 'auto' | 'manual' | 'off';

export interface StableSetting {
  mode: SourceMode;
  /** The stable folder; only used (and always set) when `mode` is `manual`. */
  path?: string;
  /** The Songs folder, when it is not `<stable folder>/Songs`; only used when `mode` is `manual`. */
  songsPath?: string | null;
}

export interface LazerSetting {
  mode: SourceMode;
  /** The lazer data folder; only used (and always set) when `mode` is `manual`. */
  path?: string;
}

export interface LocalSourceSettings {
  stable: StableSetting;
  lazer: LazerSetting;
}

/** Detect both installations: what a missing or broken settings file means. */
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
  if (mode === 'auto' || mode === 'off') return { mode };
  if (mode === 'manual' && isAbsolutePath(value.path)) return { mode, path: value.path };
  return null;
}

function stableFromJson(value: unknown): StableSetting | null {
  const base = modeAndPath(value);
  if (base === null || base.mode !== 'manual') return base;
  const songsPath = (value as Record<string, unknown>).songsPath;
  if (songsPath === undefined || songsPath === null) return base;
  return isAbsolutePath(songsPath) ? { ...base, songsPath } : null;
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
 * Reads the settings file. A missing, unreadable or malformed file, or one of
 * another version, gives {@link defaultLocalSourceSettings}.
 */
export async function readLocalSourceSettings(file: string): Promise<LocalSourceSettings> {
  try {
    const parsed = localSourceSettingsFromJson(JSON.parse(await readFile(file, 'utf-8')));
    if (parsed !== null) return parsed;
  } catch {
    // Treated like a missing file.
  }
  return defaultLocalSourceSettings();
}

/**
 * Writes the settings file through a temporary file and a rename, so that a
 * crash never leaves half a file. What is written is the settings as
 * {@link localSourceSettingsFromJson} reads them: only the fields the mode
 * uses, nothing else. Throws when the settings are malformed (for example a
 * manual mode without an absolute path).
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
  await writeFileAtomic(file, JSON.stringify(json, null, 2));
}
