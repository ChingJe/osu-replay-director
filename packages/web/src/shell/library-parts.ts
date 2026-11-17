/**
 * Small pieces the library screen draws in several places: star rating badges, the coloured
 * dots of a set's difficulties, grades, mods, accuracy and dates. Values that are not known yet
 * (a star rating still being computed, a pp value) show as "—".
 */

import { formatAccuracy, gradeLetter } from '@ord/core';
import type { AppliedMod, ReplayRank, RulesClient } from '@ord/core';
import { el } from '../dom.ts';
import type { IndexedDifficulty, IndexedReplay } from '../library/library-index.ts';
import { icon } from '../ui/icons.ts';
import { starColor, starTextColor } from '../render/star-colors.ts';
import { shownMods } from '../library/replay-model.ts';

/** Shown for a value that is not known. */
export const UNKNOWN = '—';

/** At and above this rating the badge's colour is dark enough to need a light outline. */
const DARK_STARS = 6.7;

/** A star rating as a coloured pill (`★ 5.72`); "—" in a plain pill when unknown. */
export function starBadge(stars: number | null, large = false): HTMLElement {
  const badge = el('span', { class: large ? 'sr sr--lg' : 'sr' });
  if (stars === null) {
    badge.classList.add('sr--unknown');
    badge.append(UNKNOWN);
    badge.dataset.tip = 'Star rating not computed yet';
    return badge;
  }
  badge.style.setProperty('--sc', starColor(stars));
  badge.style.setProperty('--st', starTextColor(stars));
  if (stars >= DARK_STARS) badge.classList.add('sr--dark');
  badge.append(icon('star', 'solid'), (Math.round(stars * 100) / 100).toFixed(2));
  return badge;
}

/** The colour of a difficulty's dot; a neutral grey while its rating is unknown. */
export function difficultyColour(difficulty: IndexedDifficulty): string {
  return difficulty.starRating === null
    ? 'var(--color-surface-4)'
    : starColor(difficulty.starRating);
}

/** The most dots a set shows before the rest are counted ("+3"). */
const MAX_DOTS = 16;

/**
 * One dot per difficulty in its star colour: `difficulties` all of them, those not in
 * `matches` (when given) faded.
 */
export function difficultyDots(
  difficulties: readonly IndexedDifficulty[],
  matches: readonly IndexedDifficulty[] | null = null,
): HTMLElement {
  const dots = el('span', { class: 'spread', attrs: { 'aria-hidden': 'true' } });
  for (const difficulty of difficulties.slice(0, MAX_DOTS)) {
    const dot = el('i');
    dot.style.setProperty('--c', difficultyColour(difficulty));
    if (difficulty.starRating !== null && difficulty.starRating >= DARK_STARS) {
      dot.classList.add('dark');
    }
    if (matches !== null && !matches.includes(difficulty)) dot.classList.add('off');
    dots.append(dot);
  }
  if (difficulties.length > MAX_DOTS) {
    dots.append(el('span', { class: 'spread__more', text: `+${difficulties.length - MAX_DOTS}` }));
  }
  return dots;
}

/** A grade badge (`SS`, silver for XH/SH with HD or FL; `F` for a failed play). */
export function gradeBadge(grade: ReplayRank, large = false): HTMLElement {
  return el('span', {
    class: `grade g-${grade}${large ? ' grade--lg' : ''}`,
    text: gradeLetter(grade),
    attrs: { 'data-grade': grade },
  });
}

/**
 * What the tag of a failed play says: "FAILED 63%" for a play that ended early (the share of the
 * objects it got to, when known), "FAILED (went on)" for one that failed and played to the end, as
 * multiplayer plays do. Null for a play that did not fail.
 */
export function failedTagContent(
  replay: Pick<IndexedReplay, 'failed' | 'wentOn' | 'progress'>,
): { text: string; tip: string } | null {
  if (!replay.failed) return null;
  if (replay.wentOn) {
    return {
      text: 'FAILED (went on)',
      tip: 'The player failed, and the play went on to the end',
    };
  }
  const progress = replay.progress === null ? '' : ` ${Math.floor(replay.progress * 100)}%`;
  return {
    text: `FAILED${progress}`,
    tip: 'The play ended early (the player failed or quit)',
  };
}

/** The tag of a failed play (see `failedTagContent`). */
export function failedTag(replay: IndexedReplay): HTMLElement | null {
  const content = failedTagContent(replay);
  if (content === null) return null;
  return el('span', {
    class: 'failed-tag',
    text: content.text,
    attrs: { 'data-tip': content.tip },
  });
}

/** The mods of a play as badges (`NM` for none; Classic left out). */
export function modBadges(mods: readonly AppliedMod[]): HTMLElement {
  return el(
    'span',
    { class: 'mods' },
    shownMods(mods).map((acronym) => el('span', { class: `mod mod--${acronym}`, text: acronym })),
  );
}

/** `98.76%`: two decimals, written as the game of `client` shows it (see `formatAccuracy` in core). */
export function formatAccuracyPercent(accuracy: number, client: RulesClient): string {
  return `${formatAccuracy(accuracy, client)}%`;
}

/** `312.4` pp, or "—". */
export function formatPp(pp: number | null): string {
  return pp === null ? UNKNOWN : (Math.round(pp * 10) / 10).toFixed(1);
}

/** The replay count of a set or difficulty: `▶ 4`; nothing for none. */
export function replayCount(count: number): HTMLElement | null {
  if (count === 0) return null;
  return el(
    'span',
    { class: 'rcount', attrs: { 'data-tip': `${count} replay${count === 1 ? '' : 's'}` } },
    [icon('play', 'solid'), String(count)],
  );
}
