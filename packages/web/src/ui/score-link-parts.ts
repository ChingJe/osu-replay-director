/** What the "Paste score link…" dialog is made of, which the settings' picture of it shows too. */

import type { ScoreLinkPreview } from '@ord/core';
import { el } from '../dom.ts';
import { formatReplayDate } from '../library/replay-model.ts';
import { formatCount } from '../text-format.ts';
import { icon } from './icons.ts';
import {
  formatAccuracyPercent,
  formatPp,
  gradeBadge,
  modBadges,
  statusText,
} from './score-parts.ts';

export const SCORE_LINK_PLACEHOLDER = 'https://osu.ppy.sh/scores/…';

/** The field with its button and what stands after them. */
export function scoreLinkField(
  input: HTMLElement,
  lookUp: HTMLElement,
  ...after: HTMLElement[]
): HTMLElement {
  return el('div', { class: 'score-link__field' }, [
    el('label', { class: 'input' }, [icon('link'), input]),
    lookUp,
    ...after,
  ]);
}

export function lookUpButton(): HTMLButtonElement {
  return el('button', { class: 'btn', attrs: { type: 'button', 'data-action': 'score-look-up' } }, [
    icon('search'),
    'Look up',
  ]);
}

/** What the main button says while there is a replay to download. */
export const downloadLabel = (): (Node | string)[] => [icon('download'), 'Download replay'];

export function scoreLinkCard({ score, beatmap }: ScoreLinkPreview): HTMLElement {
  const fact = (label: string, value: string): HTMLElement =>
    el('div', { attrs: { 'data-stat': label } }, [
      el('div', { class: 'stat__key', text: label }),
      el('div', { class: 'stat__value', text: value }),
    ]);
  return el('div', { class: 'score-link__card', attrs: { 'data-score': String(score.scoreId) } }, [
    el('div', { class: 'score-link__who' }, [
      gradeBadge(score.rank, true),
      el('div', {}, [
        el('b', { text: score.user.username, attrs: { 'data-field': 'player' } }),
        el('div', {
          class: 'faint',
          text: [score.user.countryCode, formatReplayDate(score.endedAt)]
            .filter((part) => part !== null)
            .join(' · '),
        }),
      ]),
      modBadges(score.mods),
    ]),
    el('div', {
      class: 'score-link__beatmap',
      text: `${beatmap.artist} - ${beatmap.title} [${beatmap.version}]`,
      attrs: { 'data-field': 'beatmap' },
    }),
    el('div', {
      class: 'faint',
      text: `mapped by ${beatmap.creator} · ${statusText(beatmap.status)}`,
    }),
    el('div', { class: 'detail__stats score-link__stats' }, [
      fact('Accuracy', formatAccuracyPercent(score.accuracy, 'lazer')),
      fact('Combo', `${formatCount(score.maxCombo)}x`),
      fact('Miss', String(score.statistics.miss)),
      fact('pp', formatPp(score.pp)),
    ]),
  ]);
}
