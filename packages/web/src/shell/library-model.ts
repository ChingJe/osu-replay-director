/** Ordering and labels of the library list, and the choice of skin. Pure. */

import type { BeatmapSetInfo, DifficultyInfo, SkinInfo } from '@ord/core';

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

/** Beatmap sets by artist, then title, then creator. */
export function sortSets(sets: readonly BeatmapSetInfo[]): BeatmapSetInfo[] {
  return [...sets].sort(
    (a, b) =>
      collator.compare(a.artist, b.artist) ||
      collator.compare(a.title, b.title) ||
      collator.compare(a.creator, b.creator),
  );
}

/**
 * Difficulties from easy to hard. Star ratings are not known yet, so the
 * order is by approach rate, then overall difficulty, then object count,
 * then name.
 */
export function sortDifficulties(difficulties: readonly DifficultyInfo[]): DifficultyInfo[] {
  return [...difficulties].sort(
    (a, b) =>
      a.ar - b.ar ||
      a.od - b.od ||
      a.objectCount - b.objectCount ||
      collator.compare(a.version, b.version),
  );
}

/** `m:ss` of a length in ms. */
export function formatLength(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** The secondary text of a difficulty row: length, approach rate, circle size and object count. */
export function difficultyLabel(difficulty: DifficultyInfo): string {
  return `${formatLength(difficulty.lengthMs)} · AR ${difficulty.ar} · CS ${difficulty.cs} · ${difficulty.objectCount} objects`;
}

/**
 * The skin to use: the remembered one while it exists, otherwise the
 * preferred one (the default skin), the first built-in skin, or the first
 * skin. Null when there are no skins.
 */
export function pickSkin(
  skins: readonly SkinInfo[],
  remembered: string | null,
  preferred: string,
): string | null {
  for (const id of [remembered, preferred]) {
    if (id !== null && skins.some((skin) => skin.id === id)) return id;
  }
  return (skins.find((skin) => skin.builtin) ?? skins[0])?.id ?? null;
}
