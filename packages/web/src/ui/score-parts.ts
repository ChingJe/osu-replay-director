/** How a score is written wherever the interface shows one: its grade, mods, accuracy and pp. */

import { formatAccuracy, gradeLetter } from '@ord/core';
import type { AppliedMod, OsuRankStatus, ReplayGrade, RulesClient } from '@ord/core';
import { el } from '../dom.ts';
import { shownMods } from '../library/replay-model.ts';

/** Shown for a value that is not known. */
export const UNKNOWN = '—';

/** A grade badge (`SS`, silver for XH/SH with HD or FL; `F` for a failed play). */
export function gradeBadge(grade: ReplayGrade, large = false): HTMLElement {
  return el('span', {
    class: `grade g-${grade}${large ? ' grade--lg' : ''}`,
    text: gradeLetter(grade),
    attrs: { 'data-grade': grade },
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

/** "graveyarded", "pending"… as a sentence says it. */
export function statusText(status: OsuRankStatus): string {
  switch (status) {
    case 'graveyard':
      return 'graveyarded';
    case 'wip':
      return 'a work in progress';
    default:
      return status;
  }
}
