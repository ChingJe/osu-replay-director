/**
 * The choices of the library screen that are remembered between sessions:
 * the skin, Auto's cursor style and whether 300 judgements show. Stored in
 * `localStorage`; anything missing or malformed falls back to the default.
 */

import { AUTO_CURSOR_STYLES, builtinSkinId } from '@ord/core';
import type { AutoCursorStyle } from '@ord/core';

export interface Prefs {
  /** Id of the selected skin; the built-in Clean skin by default. */
  skinId: string;
  autoCursorStyle: AutoCursorStyle;
  /** Whether 300 judgements are drawn; off by default. */
  showHit300: boolean;
}

export const DEFAULT_PREFS: Readonly<Prefs> = Object.freeze({
  skinId: builtinSkinId('clean'),
  autoCursorStyle: 'natural',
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

/** Reads stored prefs, keeping each valid field and defaulting the rest. */
export function parsePrefs(text: string | null): Prefs {
  let raw: unknown = null;
  try {
    raw = text === null ? null : JSON.parse(text);
  } catch {
    raw = null;
  }
  const source = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const style = source.autoCursorStyle;
  return {
    skinId:
      typeof source.skinId === 'string' && source.skinId !== ''
        ? source.skinId
        : DEFAULT_PREFS.skinId,
    autoCursorStyle: AUTO_CURSOR_STYLES.includes(style as AutoCursorStyle)
      ? (style as AutoCursorStyle)
      : DEFAULT_PREFS.autoCursorStyle,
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
