/**
 * The user's choices for the local osu! installations, kept in
 * `local-sources.json` (in the application's settings folder, which the
 * caller passes in): per installation, detect it automatically, use a folder
 * the user picked, or leave it alone.
 */

import path from 'node:path';
import { madeByNewer } from '@ord/core';
import { OrdError } from '../errors.ts';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { isRecord } from '../fs/json-guards.ts';
import { keepDamaged, readOwnJson, refuseLater } from '../fs/own-json.ts';

export const LOCAL_SOURCES_FILE = 'local-sources.json';

const SETTINGS_VERSION = 1;

export type SourceMode = 'auto' | 'manual' | 'off';

export interface LazerSetting {
  mode: SourceMode;
  /**
   * Set in every mode once named: only `manual` reads from it, but nothing is ever written into it.
   */
  path?: string;
  /** The file that held it was damaged, and it was not set since. */
  chooseAgain?: true;
}

export interface StableSetting extends LazerSetting {
  songsPath?: string | null;
}

export interface LocalSourceSettings {
  stable: StableSetting;
  lazer: LazerSetting;
  /**
   * Every Songs folder that beatmaps were found in on this computer, with its links followed:
   * nothing is written there, whichever osu! is chosen now.
   */
  knownSongs?: readonly string[];
  /** What a newer version wrote is not known: both are looked for, and nothing can be saved. */
  newerFile?: true;
}

/** How the user is told of the file. */
const FILE_WORDS = 'The file with your osu! folders';

export const newerSources = (): OrdError => new OrdError('NEWER_VERSION', madeByNewer(FILE_WORDS));

export function defaultLocalSourceSettings(): LocalSourceSettings {
  return { stable: { mode: 'auto' }, lazer: { mode: 'auto' } };
}

function lostSettings(): LocalSourceSettings {
  const lost = { mode: 'auto', chooseAgain: true } as const;
  return { stable: lost, lazer: lost };
}

export function withoutLoss(
  settings: LocalSourceSettings,
  source: 'stable' | 'lazer',
): LocalSourceSettings {
  const { chooseAgain: _, ...kept } = settings[source];
  return { ...settings, [source]: kept };
}

function isAbsolutePath(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && path.isAbsolute(value);
}

/** Null when it is malformed. */
function commonFromJson(value: unknown): LazerSetting | null {
  if (!isRecord(value)) return null;
  const { mode } = value;
  if (mode !== 'auto' && mode !== 'off' && mode !== 'manual') return null;
  const again = value.chooseAgain === true ? { chooseAgain: true as const } : {};
  if (isAbsolutePath(value.path)) return { mode, path: value.path, ...again };
  return mode === 'manual' ? null : { mode, ...again };
}

function stableFromJson(value: unknown): StableSetting | null {
  const base = commonFromJson(value);
  if (base === null) return null;
  const songsPath = (value as Record<string, unknown>).songsPath;
  if (songsPath === undefined || songsPath === null) return base;
  if (isAbsolutePath(songsPath)) return { ...base, songsPath };
  return base.mode === 'manual' ? null : base;
}

/**
 * Checks parsed JSON; null when it is not settings of this version. Throws `NEWER_VERSION` for a
 * file of a newer one. Paths must be absolute in
 * this platform's terms, since a relative path would depend on the working directory.
 */
export function localSourceSettingsFromJson(value: unknown): LocalSourceSettings | null {
  refuseLater(value, SETTINGS_VERSION, FILE_WORDS);
  if (!isRecord(value) || value.version !== SETTINGS_VERSION) return null;
  const stable = stableFromJson(value.stable);
  const lazer = commonFromJson(value.lazer);
  if (stable === null || lazer === null) return null;
  const knownSongs = Array.isArray(value.knownSongs) ? value.knownSongs.filter(isAbsolutePath) : [];
  return { stable, lazer, ...(knownSongs.length === 0 ? {} : { knownSongs }) };
}

/**
 * Reads the settings file. A missing file gives {@link defaultLocalSourceSettings}; for a malformed
 * one `onDamaged` is called, and both installations have to be chosen again; one of a newer version
 * is told by `newerFile`. Throws when the file is there and cannot be read (another program holds it).
 */
export async function readLocalSourceSettings(
  file: string,
  onDamaged: () => void = () => {},
): Promise<LocalSourceSettings> {
  const read = await readOwnJson(file, localSourceSettingsFromJson);
  if (read.state === 'ok') return read.value;
  if (read.state === 'missing') return defaultLocalSourceSettings();
  if (read.state === 'newer') return { ...defaultLocalSourceSettings(), newerFile: true };
  onDamaged();
  return lostSettings();
}

/**
 * Writes the settings file through a temporary file and a rename, so that a
 * crash never leaves half a file. What is written is the settings as
 * {@link localSourceSettingsFromJson} reads them, nothing else. A damaged file
 * is kept beside it (`.damaged`). Throws when the settings are malformed (for
 * example a manual mode without an absolute path), when the file is there
 * and cannot be read, and when a newer version wrote it.
 */
export async function writeLocalSourceSettings(
  file: string,
  settings: LocalSourceSettings,
): Promise<void> {
  const checked = localSourceSettingsFromJson({ ...settings, version: SETTINGS_VERSION });
  if (checked === null) throw new Error('The local source settings are malformed.');
  const json = { version: SETTINGS_VERSION, ...checked };
  await keepDamaged(file, localSourceSettingsFromJson);
  await writeFileAtomic(file, JSON.stringify(json, null, 2));
}
