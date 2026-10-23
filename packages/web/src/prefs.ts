/**
 * The choices that are remembered between sessions: the skin, how Auto plays
 * (its cursor's style, the natural cursor's keys, seed and options, and its mods),
 * whether 300 judgements show, the volume, the library screen's tab, filter, sorts and
 * selection, the interface's theme and layout, the player's look (background dim, cursor size,
 * audio offset), the export defaults and the rebound shortcut keys. Stored in `localStorage`;
 * anything missing or malformed falls back to the default, so prefs saved by older versions
 * still load.
 */

import {
  AUTO_CURSOR_STYLES,
  DEFAULT_SKIN_ID,
  NATURAL_PRESET_IDS,
  NATURAL_TUNING_DEFAULTS,
  formatLibraryId,
  normalizeAutoCursor,
  parseLibraryId,
} from '@ord/core';
import type { AppliedMod, AutoCursorStyle, NaturalPresetId, NormalizedAutoCursor } from '@ord/core';
import { DEFAULT_VOLUME, VOLUME_CHANNELS, normalizePercent } from './audio/volume.ts';
import type { VolumeSettings } from './audio/volume.ts';
import {
  DEFAULT_EXPORT_PREFS,
  DEFAULT_PLAYBACK_PREFS,
  parseExportPrefs,
  parsePlaybackPrefs,
} from './export-prefs.ts';
import type { ExportPrefs, PlaybackPrefs } from './export-prefs.ts';
import { DEFAULT_LIBRARY_PREFS, parseLibraryPrefs } from './library-prefs.ts';
import type { LibraryPrefs } from './library-prefs.ts';
import { normalizeAutoMods } from './playback/auto-mods.ts';
import { DEFAULT_SHORTCUT_PREFS, parseShortcutPrefs } from './shortcut-prefs.ts';
import type { ShortcutPrefs } from './shortcut-prefs.ts';
import { DEFAULT_APPEARANCE, parseAppearance } from './appearance-prefs.ts';
import type { AppearanceSettings } from './appearance-prefs.ts';

/** How Auto plays, as the user set it up: its cursor and its mods (with their speed). */
export interface AutoSettings {
  /** Auto's cursor: the style, and the natural cursor's keys, seed and options. */
  readonly cursor: NormalizedAutoCursor;
  /** The preset the natural cursor's options started from (shown as changed when they differ). */
  readonly naturalPreset: NaturalPresetId;
  /**
   * The mods Auto plays with, chosen in the library's Auto tab: only those of
   * `AUTO_MOD_ACRONYMS`, without conflicts, in core's canonical order, a speed mod's custom
   * speed as its `speed_change` (see `normalizeAutoMods`). None by default.
   */
  readonly mods: readonly AppliedMod[];
}

export interface Prefs {
  /** Library id of the selected skin; the built-in Clean skin by default. */
  skinId: string;
  auto: AutoSettings;
  /** Whether 300 judgements are drawn; off by default. */
  showHit300: boolean;
  /** The master, music and effects volumes, in percent. */
  volume: VolumeSettings;
  library: LibraryPrefs;
  /** The interface's theme and layout options. */
  appearance: AppearanceSettings;
  /** The player's look and the preview's audio offset (the settings' Playback category). */
  playback: PlaybackPrefs;
  /** What a new export starts from (the settings' Video export category). */
  export: ExportPrefs;
  /** Rebound shortcut keys (the settings' Keyboard shortcuts category). */
  shortcuts: ShortcutPrefs;
}

/**
 * The part of Auto's settings the natural cursor's panel sets: its keys, seed and options, and
 * the preset. Not the cursor's style, which the cursor menus set.
 */
export type NaturalPart = Pick<NormalizedAutoCursor, 'keys' | 'seed' | 'tuning'> &
  Pick<AutoSettings, 'naturalPreset'>;

/** `settings` with the natural cursor's part replaced; everything else (the style) is kept. */
export function withNaturalPart(settings: AutoSettings, part: NaturalPart): AutoSettings {
  const { keys, seed, tuning, naturalPreset } = part;
  return { ...settings, cursor: { ...settings.cursor, keys, seed, tuning }, naturalPreset };
}

/**
 * `current` with only the parts of Auto's settings that changed from `before` to `after` taken
 * from `after`: a view that started from `before` (the player) changes what it changed, and keeps
 * what was changed elsewhere meanwhile (the settings' default cursor).
 */
export function mergeAutoChange(
  current: AutoSettings,
  before: AutoSettings,
  after: AutoSettings,
): AutoSettings {
  const changed = (a: unknown, b: unknown): boolean => JSON.stringify(a) !== JSON.stringify(b);
  const cursor = { ...current.cursor };
  for (const key of Object.keys(after.cursor) as (keyof NormalizedAutoCursor)[]) {
    if (changed(before.cursor[key], after.cursor[key])) {
      (cursor as Record<string, unknown>)[key] = after.cursor[key];
    }
  }
  return {
    cursor,
    naturalPreset: changed(before.naturalPreset, after.naturalPreset)
      ? after.naturalPreset
      : current.naturalPreset,
    mods: changed(before.mods, after.mods) ? after.mods : current.mods,
  };
}

export const DEFAULT_AUTO_SETTINGS: AutoSettings = Object.freeze({
  // The application plays the natural cursor by default (core's own default is lazer's).
  cursor: Object.freeze({
    style: 'natural',
    keys: 'hybrid',
    seed: 1,
    tuning: NATURAL_TUNING_DEFAULTS,
  }),
  naturalPreset: 'conservative',
  mods: Object.freeze([]),
});

export const DEFAULT_PREFS: Readonly<Prefs> = Object.freeze({
  skinId: DEFAULT_SKIN_ID,
  auto: DEFAULT_AUTO_SETTINGS,
  showHit300: false,
  volume: DEFAULT_VOLUME,
  library: DEFAULT_LIBRARY_PREFS,
  appearance: DEFAULT_APPEARANCE,
  playback: DEFAULT_PLAYBACK_PREFS,
  export: DEFAULT_EXPORT_PREFS,
  shortcuts: DEFAULT_SHORTCUT_PREFS,
});

const STORAGE_KEY = 'ord.prefs';

/** Minimal `Storage` so that tests can pass a fake. */
export type PrefsStorage = Pick<Storage, 'getItem' | 'setItem'>;

function storage(): PrefsStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * The stored skin id in its current form. Versions before library ids had
 * sources saved an imported skin by its bare folder name (it could not
 * contain `:`); that becomes `imported:<name>`. Anything else that is not a
 * library id falls back to the default skin.
 */
function migrateSkinId(value: unknown): string {
  if (typeof value !== 'string' || value === '') return DEFAULT_PREFS.skinId;
  if (parseLibraryId(value) !== null) return value;
  if (!value.includes(':')) return formatLibraryId({ source: 'imported', id: value });
  return DEFAULT_PREFS.skinId;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

/**
 * Auto's settings from stored prefs: `auto`, or in prefs saved before it existed the flat
 * fields `autoCursorStyle`, `autoKeys`, `autoSeed`, `naturalPreset` and `naturalTuning`
 * (also when `auto` is there but not an object). Each part that is missing or not valid falls
 * back to the default.
 */
function parseAutoSettings(source: Record<string, unknown>): AutoSettings {
  const nested = source.auto;
  const stored =
    typeof nested !== 'object' || nested === null || Array.isArray(nested)
      ? {
          cursor: {
            style: source.autoCursorStyle,
            keys: source.autoKeys,
            seed: source.autoSeed,
            tuning: source.naturalTuning,
          },
          naturalPreset: source.naturalPreset,
        }
      : (nested as Record<string, unknown>);
  const rawCursor = asRecord(stored.cursor);
  const cursor = normalizeAutoCursor(rawCursor);
  const preset = stored.naturalPreset;
  return {
    cursor: AUTO_CURSOR_STYLES.includes(rawCursor.style as AutoCursorStyle)
      ? cursor
      : { ...cursor, style: DEFAULT_AUTO_SETTINGS.cursor.style },
    naturalPreset: NATURAL_PRESET_IDS.includes(preset as NaturalPresetId)
      ? (preset as NaturalPresetId)
      : DEFAULT_AUTO_SETTINGS.naturalPreset,
    mods: normalizeAutoMods(stored.mods),
  };
}

/** The stored volumes: each that is missing or not a number takes its default. */
function parseVolume(value: unknown): VolumeSettings {
  const source = asRecord(value);
  const volume = { ...DEFAULT_VOLUME };
  for (const channel of VOLUME_CHANNELS) {
    volume[channel] = normalizePercent(source[channel]) ?? DEFAULT_VOLUME[channel];
  }
  return volume;
}

/** Reads stored prefs, keeping each valid field (migrated to its current form) and defaulting the rest. */
export function parsePrefs(text: string | null): Prefs {
  let raw: unknown = null;
  try {
    raw = text === null ? null : JSON.parse(text);
  } catch {
    raw = null;
  }
  const source = asRecord(raw);
  return {
    skinId: migrateSkinId(source.skinId),
    auto: parseAutoSettings(source),
    showHit300:
      typeof source.showHit300 === 'boolean' ? source.showHit300 : DEFAULT_PREFS.showHit300,
    volume: parseVolume(source.volume),
    library: parseLibraryPrefs(source.library),
    appearance: parseAppearance(source.appearance),
    playback: parsePlaybackPrefs(source.playback),
    export: parseExportPrefs(source.export),
    shortcuts: parseShortcutPrefs(source.shortcuts),
  };
}

export function loadPrefs(store: PrefsStorage | null = storage()): Prefs {
  try {
    return parsePrefs(store?.getItem(STORAGE_KEY) ?? null);
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(prefs: Prefs, store: PrefsStorage | null = storage()): void {
  try {
    store?.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Storage may be full or disabled; the choice then only lasts this session.
  }
}
