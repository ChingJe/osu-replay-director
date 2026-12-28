/**
 * The Project section of the Media tab: the project's own media (the song, the play, its sound,
 * the beatmap's background, the failure effect, the cards), each a row like a clip of a video
 * editor's project panel, with how many clips of it the time line has. A row is pressed to Add its
 * clips where the rules put them, or dragged onto a track; one that was deleted from the time line
 * can be added again.
 */

import {
  BEATMAP_VIDEO_TRACK,
  PROJECT_MEDIA,
  isBeatmapVideoTrack,
  PROJECT_MEDIA_NAMES,
  projectMediaAvailable,
  previewPoint,
  playsLength,
  projectMediaUses,
  soundExtentOf,
} from '@ord/core/edit';
import type { EditTimeline, PlaysFacts, ProjectMedia, ProjectMediaParams } from '@ord/core/edit';
import { el } from '../../dom.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { formatLength, formatTenths } from '../../ui/time-format.ts';
import type { BeatmapVideoFile } from '../../assets/beatmap-video-import.ts';
import type { BinState } from '../library/bin.ts';
import { bin } from '../library/bin.ts';
import type { LibraryItem } from '../library/library-add.ts';

/** The tag in the thumbnail of each item. */
const TAGS: Readonly<Record<ProjectMedia, string>> = {
  songPreview: 'SONG',
  songStart: 'SONG',
  gameplayAudio: 'GAME',
  playfield: 'PLAY',
  background: 'BG',
  storyboard: 'SB',
  failure: 'FAIL',
  playerCard: 'CARD',
  beatmapCard: 'CARD',
  results: 'CARD',
};

/** What an item is, as the hover tip of its row says it. */
const TIPS: Readonly<Record<ProjectMedia, string>> = {
  songPreview: 'The beatmap’s song, from its preview point to its end',
  songStart: 'The beatmap’s song from its first second',
  gameplayAudio: 'The play’s sound: hitsounds and music as heard in the game',
  playfield: 'The replay itself',
  background: 'The beatmap’s picture',
  storyboard: 'The beatmap’s storyboard',
  failure: 'The failure effect, with its sound',
  playerCard: 'Avatar, rank and pp',
  beatmapCard: 'Title, difficulty and stars',
  results: 'Grade, accuracy and score',
};

/** The line under an item's name: where it starts or how long it is. */
function detailOf(
  item: ProjectMedia,
  params: Readonly<ProjectMediaParams>,
  timeline: Readonly<EditTimeline>,
  plays: PlaysFacts,
): string {
  const { rules } = params;
  const { first: facts } = plays;
  const lengthOf = ({ start, end }: { start: number; end: number }): string =>
    formatLength((end - start) / timeline.clockRate);
  switch (item) {
    case 'songPreview':
      return `from ${formatTenths(previewPoint(facts))}`;
    case 'songStart':
      return `from 0:00 · ${formatLength(facts.songLength)}`;
    case 'gameplayAudio':
      return lengthOf(soundExtentOf(timeline, 1));
    case 'playfield':
      return lengthOf(timeline.playExtent);
    case 'background':
      return formatLength(playsLength(timeline, plays, rules.failure.effectMs));
    case 'storyboard':
      return formatLength(playsLength(timeline, plays, 0));
    case 'failure':
      return formatLength(rules.failure.effectMs);
    case 'playerCard':
      return formatLength(rules.intro.playerCard.duration);
    case 'beatmapCard':
      return formatLength(rules.intro.beatmapCard.duration);
    case 'results':
      return formatLength(rules.outro.results.duration);
  }
}

/** `used · 2 clips`, or `not used`: the project panel's mark. */
function useMark(count: number): string {
  if (count === 0) return 'not used';
  return `used · ${count} clip${count === 1 ? '' : 's'}`;
}

export interface ProjectSectionConfig {
  readonly state: StudioState;
  /** Where the section's folded state is kept. */
  readonly bins: BinState;
  /** What a clip of the project's own media starts with now (see `projectMediaParams`). */
  params(): ProjectMediaParams;
  /** Puts `item` on the timeline at the playhead; settles once it is, or why not is said. */
  add(item: LibraryItem): Promise<void>;
  /** Makes `node` draggable onto a track of the timeline as `item`. */
  draggable(node: HTMLElement, item: LibraryItem): void;
  /** The beatmap's video: listed when the beatmap has one and its file is there. */
  readonly beatmapVideo: BeatmapVideoFile;
  /** Brings the beatmap's video in and puts it on its track; settles once it has, or why not is said. */
  addBeatmapVideo(file: Extract<BeatmapVideoFile, { kind: 'found' }>): Promise<void>;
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
      attrs: {
        'data-project': media,
        'data-focus-key': media,
        'data-uses': String(uses),
        'data-tip': TIPS[media],
        tabindex: '0',
      },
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

/** The row of the beatmap's video: pressed to Add it, never dragged (its file has to be brought in first). */
function beatmapVideoRow(
  config: ProjectSectionConfig,
  file: Extract<BeatmapVideoFile, { kind: 'found' }>,
  uses: number,
): HTMLElement {
  const add = el('button', {
    class: 'btn btn--sm btn--ghost studio-media__add',
    text: 'Add',
    attrs: { type: 'button', 'data-project-add': 'beatmapVideo' },
  });
  add.addEventListener('click', () => void config.addBeatmapVideo(file));
  return el(
    'div',
    {
      class: 'studio-media studio-media--project',
      attrs: {
        'data-project': 'beatmapVideo',
        'data-focus-key': 'beatmapVideo',
        'data-uses': String(uses),
        'data-tip': 'The video the beatmap plays behind its objects, without its sound',
        tabindex: '0',
      },
    },
    [
      el(
        'div',
        { class: 'studio-file__thumb studio-media__tag', attrs: { 'aria-hidden': 'true' } },
        [el('span', { text: 'VIDEO' })],
      ),
      el('div', { class: 'studio-media__body' }, [
        el('span', { class: 'studio-media__name', text: BEATMAP_VIDEO_TRACK }),
        el('span', {
          class: 'studio-media__detail',
          text: file.filename.split('/').at(-1) ?? file.filename,
        }),
        el('span', {
          class: `studio-media__use${uses === 0 ? ' studio-media__use--none' : ''}`,
          text: useMark(uses),
          attrs: { 'data-use': '' },
        }),
      ]),
      add,
    ],
  );
}

/** How many clips are on the track of the beatmap's video (every clip of it counts, as for the other items). */
function beatmapVideoUses(timeline: Readonly<EditTimeline>): number {
  return timeline.video
    .filter((track) => isBeatmapVideoTrack(track))
    .reduce((count, track) => count + track.clips.length, 0);
}

/** The section: its head and a row for each item the play has. */
export function projectSection(config: ProjectSectionConfig): HTMLElement[] {
  const { state } = config;
  const { facts } = state.editContext();
  const params = config.params();
  const { timeline } = state.committed;
  const rows = PROJECT_MEDIA.filter((media) => projectMediaAvailable(media, facts.first)).map(
    (media) =>
      row(
        config,
        media,
        detailOf(media, params, timeline, facts),
        projectMediaUses(timeline, media),
      ),
  );
  if (config.beatmapVideo.kind === 'found') {
    rows.push(beatmapVideoRow(config, config.beatmapVideo, beatmapVideoUses(timeline)));
  }
  return bin(
    config.bins,
    { id: 'media-project', title: 'Project', count: rows.length, help: 'placing-media' },
    rows,
  );
}
