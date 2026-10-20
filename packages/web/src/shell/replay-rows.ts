/**
 * The replay rows of the library screen: the replays listed under their
 * difficulty, each with a play button, and the section of replays whose
 * beatmap is not in the library.
 */

import type { ReplayInfo } from '@ord/core';
import { el } from '../dom.ts';
import { icon } from '../ui/icons.ts';
import { playerLabel, replayLabel, shownMods } from './replay-model.ts';
import { itemBadges } from './source-badges.ts';

function modBadges(replay: ReplayInfo): HTMLElement {
  return el(
    'span',
    { class: 'mods' },
    shownMods(replay.mods).map((acronym) =>
      el('span', { class: `mod mod--${acronym}`, text: acronym }),
    ),
  );
}

/** The parts every replay row shows: mods, player, accuracy and counts, client, sources. */
function replayCells(replay: ReplayInfo): HTMLElement[] {
  return [
    modBadges(replay),
    el('span', { class: 'library-replay__player', text: playerLabel(replay) }),
    el('span', { class: 'end meta num', text: replayLabel(replay) }),
    el('span', {
      class: 'badge',
      text: replay.client,
      attrs: { 'data-tip': `Recorded with osu! ${replay.client}` },
    }),
    ...itemBadges(replay),
  ];
}

/** A replay of a difficulty in the library, with a button that plays it. */
export function replayRow(replay: ReplayInfo, onPlay: () => void): HTMLElement {
  const play = el(
    'button',
    {
      class: 'btn btn--sm',
      attrs: { type: 'button', 'data-action': 'play-replay', 'data-tip': 'Play this replay' },
    },
    [icon('play', 'solid'), 'Play'],
  );
  play.addEventListener('click', onPlay);
  return el(
    'div',
    {
      class: 'row library-replay',
      attrs: { 'data-replay': replay.id, 'data-beatmap-md5': replay.beatmapMd5 ?? '' },
    },
    [...replayCells(replay), play],
  );
}

/**
 * The replays whose beatmap is not in the library, each with the beatmap's
 * MD5 (what identifies it) and the file it was imported from, whose name
 * often says which beatmap it is. Nothing when there are none.
 */
export function unmatchedReplaysSection(replays: readonly ReplayInfo[]): HTMLElement[] {
  if (replays.length === 0) return [];
  return [
    el('div', { class: 'library-set library-unmatched', attrs: { id: 'unmatched-replays' } }, [
      el('div', { class: 'library-set__head' }, [
        el('span', { class: 'library-set__title', text: 'Unmatched replays' }),
        el('span', {
          class: 'faint',
          text: 'Their beatmaps are not in the library. Import a beatmap to play its replays.',
        }),
      ]),
      ...replays.map((replay) =>
        el(
          'div',
          {
            class: 'row library-replay',
            attrs: { 'data-replay': replay.id, 'data-beatmap-md5': replay.beatmapMd5 ?? '' },
          },
          [
            ...replayCells(replay),
            el('div', { class: 'library-replay__missing' }, [
              el('span', { class: 'badge badge--warning' }, [
                icon('triangle-alert'),
                'Beatmap missing',
              ]),
              el('span', { text: 'MD5' }),
              el('span', {
                class: 'mono',
                text: replay.beatmapMd5 ?? 'unknown',
                attrs: { 'data-field': 'md5' },
              }),
              el('span', { class: 'faint', text: `· ${replay.fileName}` }),
            ]),
          ],
        ),
      ),
    ]),
  ];
}
