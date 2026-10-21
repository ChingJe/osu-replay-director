/**
 * The choices that are remembered between sessions: the skin, Auto's cursor
 * (its style, and the natural cursor's keys, seed and options) and whether
 * 300 judgements show. Stored in `localStorage`; anything missing or
 * malformed falls back to the default.
 */

import {
  AUTO_CURSOR_STYLES,
  AUTO_KEY_STYLES,
  DEFAULT_SKIN_ID,
  NATURAL_PRESET_IDS,
  NATURAL_TUNING_DEFAULTS,
  formatLibraryId,
  normalizeAutoCursor,
  normalizeNaturalTuning,
  parseLibraryId,
} from '@ord/core';
import type { AutoCursorStyle, AutoKeyStyle, NaturalPresetId, NaturalTuning } from '@ord/core';

export interface Prefs {
  /** Library id of the selected skin; the built-in Clean skin by default. */
  skinId: string;
  autoCursorStyle: AutoCursorStyle;
  /** How the natural cursor uses its keys. */
  autoKeys: AutoKeyStyle;
  /** The natural cursor's seed (one virtual player per seed). */
  autoSeed: number;
  /** The preset the natural cursor's options started from (shown as changed when they differ). */
  naturalPreset: NaturalPresetId;
  naturalTuning: NaturalTuning;
  /** Whether 300 judgements are drawn; off by default. */
  showHit300: boolean;
}

export const DEFAULT_PREFS: Readonly<Prefs> = Object.freeze({
  skinId: DEFAULT_SKIN_ID,
  autoCursorStyle: 'natural',
  autoKeys: 'hybrid',
  autoSeed: 1,
  naturalPreset: 'conservative',
  naturalTuning: NATURAL_TUNING_DEFAULTS,
  showHit300: false,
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

/** Reads stored prefs, keeping each valid field (migrated to its current form) and defaulting the rest. */
export function parsePrefs(text: string | null): Prefs {
  let raw: unknown = null;
  try {
    raw = text === null ? null : JSON.parse(text);
  } catch {
    raw = null;
  }
  const source = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const style = source.autoCursorStyle;
  const keys = source.autoKeys;
  const preset = source.naturalPreset;
  return {
    skinId: migrateSkinId(source.skinId),
    autoCursorStyle: AUTO_CURSOR_STYLES.includes(style as AutoCursorStyle)
      ? (style as AutoCursorStyle)
      : DEFAULT_PREFS.autoCursorStyle,
    autoKeys: AUTO_KEY_STYLES.includes(keys as AutoKeyStyle)
      ? (keys as AutoKeyStyle)
      : DEFAULT_PREFS.autoKeys,
    autoSeed: normalizeAutoCursor({ seed: source.autoSeed }).seed,
    naturalPreset: NATURAL_PRESET_IDS.includes(preset as NaturalPresetId)
      ? (preset as NaturalPresetId)
      : DEFAULT_PREFS.naturalPreset,
    naturalTuning: normalizeNaturalTuning(source.naturalTuning),
    showHit300:
      typeof source.showHit300 === 'boolean' ? source.showHit300 : DEFAULT_PREFS.showHit300,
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
