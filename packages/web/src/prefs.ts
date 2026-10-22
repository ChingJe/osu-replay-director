/**
 * The choices that are remembered between sessions: the skin, how Auto plays
 * (its cursor's style, and the natural cursor's keys, seed and options),
 * whether 300 judgements show, and the volume. Stored in `localStorage`; anything missing or
 * malformed falls back to the default.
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
import type { AutoCursorStyle, NaturalPresetId, NormalizedAutoCursor } from '@ord/core';
import { DEFAULT_VOLUME, VOLUME_CHANNELS, normalizePercent } from './audio/volume.ts';
import type { VolumeSettings } from './audio/volume.ts';

/**
 * How Auto plays, as the user set it up. One value, so that what Auto will gain (its mods and
 * speed) joins it here rather than as more separate fields.
 */
export interface AutoSettings {
  /** Auto's cursor: the style, and the natural cursor's keys, seed and options. */
  readonly cursor: NormalizedAutoCursor;
  /** The preset the natural cursor's options started from (shown as changed when they differ). */
  readonly naturalPreset: NaturalPresetId;
}

export interface Prefs {
  /** Library id of the selected skin; the built-in Clean skin by default. */
  skinId: string;
  auto: AutoSettings;
  /** Whether 300 judgements are drawn; off by default. */
  showHit300: boolean;
  /** The master, music and effects volumes, in percent. */
  volume: VolumeSettings;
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

export const DEFAULT_AUTO_SETTINGS: AutoSettings = Object.freeze({
  // The application plays the natural cursor by default (core's own default is lazer's).
  cursor: Object.freeze({
    style: 'natural',
    keys: 'hybrid',
    seed: 1,
    tuning: NATURAL_TUNING_DEFAULTS,
  }),
  naturalPreset: 'conservative',
});

export const DEFAULT_PREFS: Readonly<Prefs> = Object.freeze({
  skinId: DEFAULT_SKIN_ID,
  auto: DEFAULT_AUTO_SETTINGS,
  showHit300: false,
  volume: DEFAULT_VOLUME,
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
