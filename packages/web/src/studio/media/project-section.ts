/**
 * The Project section of the Media tab: the project's own media (the song, the play, its sound,
 * the beatmap's background, the failure effect, the cards), each a row like a clip of a video
 * editor's project panel, with how many clips of it the time line has. A row is pressed to Add its
 * clips where the rules put them, or dragged onto a track; one that was deleted from the time line
 * can be added again.
 */

import {
  PROJECT_MEDIA,
  PROJECT_MEDIA_NAMES,
  projectMediaAvailable,
  projectMediaUses,
  timelineRulesOf,
} from '@ord/core/edit';
import type { PlayFacts, ProjectMedia, ProjectMediaParams } from '@ord/core/edit';
import { el } from '../../dom.ts';
import type { Prefs } from '../../prefs/prefs.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { formatLength, formatTenths } from '../../ui/time-format.ts';
import type { LibraryItem } from '../library-add.ts';

/**
 * What the project's own media take from the time line rules and the settings: the cards'
 * lengths and the failure effect as the project has them now (the settings where it has none),
 * and the dimming of the background under the gameplay.
 */
export function projectMediaParams(state: StudioState, prefs: Prefs): ProjectMediaParams {
  return {
    rules: timelineRulesOf(state.committed.timeline, prefs.export.timeline),
    gameplayBackground: { dim: prefs.playback.backgroundDim / 100, blur: 0, colour: null },
  };
}

/** The tag in the thumbnail of each item. */
const TAGS: Readonly<Record<ProjectMedia, string>> = {
  songPreview: 'SONG',
  songStart: 'SONG',
  gameplayAudio: 'GAME',
  playfield: 'PLAY',
  background: 'BG',
  failure: 'FAIL',
  playerCard: 'CARD',
  beatmapCard: 'CARD',
  results: 'CARD',
};

/** What an item is, in a line under its name. */
function detailOf(
  item: ProjectMedia,
  facts: Readonly<PlayFacts>,
  params: Readonly<ProjectMediaParams>,
  play: number,
): string {
  const { rules } = params;
  switch (item) {
    case 'songPreview': {
      const point =
        facts.previewTime !== null && facts.previewTime >= 0
          ? facts.previewTime
          : 0.4 * facts.songLength;
      return `the beatmap’s song from ${formatTenths(point)} to its end`;
    }
    case 'songStart':
      return `the beatmap’s song from 0:00 · ${formatLength(facts.songLength)}`;
    case 'gameplayAudio':
      return `the play’s sound · ${formatLength(play)}`;
    case 'playfield':
      return `the replay · ${formatLength(play)}`;
    case 'background':
      return `the beatmap’s picture · ${formatLength(play + (facts.play.failTime === null ? 0 : rules.failure.effectMs))}`;
    case 'failure':
      return `${rules.failure.style} · ${formatLength(rules.failure.effectMs)} · with its sound`;
    case 'playerCard':
      return `${formatLength(rules.intro.playerCard.duration)} · avatar, rank, pp`;
    case 'beatmapCard':
      return `${formatLength(rules.intro.beatmapCard.duration)} · title, difficulty, stars`;
    case 'results':
      return `${formatLength(rules.outro.results.duration)} · grade, accuracy, score`;
  }
}

/** `used · 2 clips`, or `not used`: the project panel's mark. */
export function useMark(count: number): string {
  if (count === 0) return 'not used';
  return `used · ${count} clip${count === 1 ? '' : 's'}`;
}

export interface ProjectSectionConfig {
  readonly state: StudioState;
  prefs(): Prefs;
  /** Puts `item` on the timeline at the playhead; settles once it is, or why not is said. */
  add(item: LibraryItem): Promise<void>;
  /** Makes `node` draggable onto a track of the timeline as `item`. */
  draggable(node: HTMLElement, item: LibraryItem): void;
}

/** One row of the section. */
function row(
  config: ProjectSectionConfig,
  media: ProjectMedia,
  detail: string,
  uses: number,
): HTMLElement {
  const item: LibraryItem = { kind: 'project', item: media };
  const add = el('button', {
    class: 'btn btn--sm btn--ghost studio-media__add',
    text: 'Add',
    attrs: { type: 'button', 'data-project-add': media },
  });
  add.addEventListener('click', () => void config.add(item));
  const node = el(
    'div',
    {
      class: 'studio-media studio-media--project',
      attrs: { 'data-project': media, 'data-uses': String(uses), tabindex: '0' },
    },
    [
      el(
        'div',
        { class: 'studio-file__thumb studio-media__tag', attrs: { 'aria-hidden': 'true' } },
        [el('span', { text: TAGS[media] })],
      ),
      el('div', { class: 'studio-media__body' }, [
        el('span', { class: 'studio-media__name', text: PROJECT_MEDIA_NAMES[media] }),
        el('span', { class: 'studio-media__detail', text: detail }),
        el('span', {
          class: `studio-media__use${uses === 0 ? ' studio-media__use--none' : ''}`,
          text: useMark(uses),
          attrs: { 'data-use': '' },
        }),
      ]),
      add,
    ],
  );
  config.draggable(node, item);
  return node;
}

/** The section: its heading and a row for each item the play has. */
export function projectSection(config: ProjectSectionConfig): HTMLElement[] {
  const { state } = config;
  const { facts } = state.editContext();
  const params = projectMediaParams(state, config.prefs());
  const { timeline } = state.committed;
  const play = (timeline.playExtent.end - timeline.playExtent.start) / timeline.clockRate;
  return [
    el('div', { class: 'studio-sec studio-media__head', attrs: { 'data-project-section': '' } }, [
      el('span', { text: 'Project' }),
      el('span', { class: 'studio-media__sub', text: 'from this replay and beatmap' }),
    ]),
    ...PROJECT_MEDIA.filter((media) => projectMediaAvailable(media, facts)).map((media) =>
      row(config, media, detailOf(media, facts, params, play), projectMediaUses(timeline, media)),
    ),
  ];
}
