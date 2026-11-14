/**
 * The project's own media: what a time line is made of that is not a file of the user: the song,
 * the sound of the play, the play itself, the beatmap's background, the cards and the failure
 * effect. Each is an item that can be put on the time line (again, after it was deleted, or a
 * second time), as a video editor's project panel offers its clips. `projectMediaClips` makes the
 * clips of an item the way a new project makes them; `placeMedia` (ops/place-media.ts) finds
 * their tracks.
 */

import type { SceneKind } from '../scene-kinds.ts';
import type { BackgroundLook } from './build-timeline.ts';
import type { AudioClip, EditTimeline, VideoClip } from './edit-timeline.ts';
import { AUDIO_DEFAULTS, CLIP_DEFAULTS, restingTransform } from './element-tracks.ts';
import { MIN_CLIP_MS } from './limits.ts';
import type { NewClip } from './ops/timeline-edit.ts';
import type { PlayFacts } from './play-facts.ts';
import type { TimelineRules } from './rules.ts';
import type { VideoLayout } from '../layout/layout.ts';

/** The items of the project's own media, in the order the Media tab lists them. */
export const PROJECT_MEDIA = [
  'songPreview',
  'songStart',
  'gameplayAudio',
  'playfield',
  'background',
  'failure',
  'playerCard',
  'beatmapCard',
  'results',
] as const;

export type ProjectMedia = (typeof PROJECT_MEDIA)[number];

/** What an item is called in the Media tab and in the history. */
export const PROJECT_MEDIA_NAMES: Readonly<Record<ProjectMedia, string>> = Object.freeze({
  songPreview: 'Song · preview point',
  songStart: 'Song · from the start',
  gameplayAudio: 'Gameplay audio',
  playfield: 'Playfield',
  background: 'Background',
  failure: 'Failure effect',
  playerCard: 'Player card',
  beatmapCard: 'Beatmap card',
  results: 'Results card',
});

/** What a new clip of an item takes besides the play: the time line rules, and the gameplay's background. */
export interface ProjectMediaParams {
  /** The cards' lengths, the failure effect's style and length, the stems of the game sound. */
  rules: Readonly<TimelineRules>;
  /** How the background clip under the gameplay starts out. */
  gameplayBackground: Readonly<BackgroundLook>;
}

/**
 * The kind of track an item's clips go on, by what is on it: the tracks of one sort are kept
 * apart from the others, as a new project keeps the cards, the play and the background on tracks
 * of their own. The failure effect is of the playfield's sort (a new project has it after the play
 * on that track), its sound of the game sound's.
 */
export type MediaSort = 'card' | 'playfield' | 'background' | 'song' | 'gameplay';

/** The sort of a clip; null for a clip that is no project media (an element, a file of the user). */
export function mediaSortOf(clip: Readonly<VideoClip | AudioClip>): MediaSort | null {
  switch (clip.kind) {
    case 'scene':
      return 'card';
    case 'playfield':
    case 'fail':
      return 'playfield';
    case 'background':
      return 'background';
    case 'song':
      return 'song';
    case 'gameplayAudio':
      return 'gameplay';
    default:
      return null;
  }
}

/** Whether an item is picture or sound: the kind of track a drag of it may be dropped on. */
export function projectMediaLane(item: ProjectMedia): 'video' | 'audio' {
  return item === 'songPreview' || item === 'songStart' || item === 'gameplayAudio'
    ? 'audio'
    : 'video';
}

/** Whether the play has what the item shows: the failure effect is only of a play that failed. */
export function projectMediaAvailable(item: ProjectMedia, facts: Readonly<PlayFacts>): boolean {
  return item !== 'failure' || facts.play.failTime !== null;
}

const SCENES: Readonly<Partial<Record<ProjectMedia, SceneKind>>> = {
  playerCard: 'playerCard',
  beatmapCard: 'beatmapCard',
  results: 'results',
};

/**
 * How many clips of `timeline` are of `item` (the use count of a project panel). Both song
 * items count every song clip: they are one source.
 */
export function projectMediaUses(timeline: Readonly<EditTimeline>, item: ProjectMedia): number {
  const scene = SCENES[item];
  const is = (clip: Readonly<VideoClip | AudioClip>): boolean => {
    if (scene !== undefined) return clip.kind === 'scene' && clip.scene === scene;
    switch (item) {
      case 'songPreview':
      case 'songStart':
        return clip.kind === 'song';
      case 'gameplayAudio':
        return clip.kind === 'gameplayAudio' && clip.part === 'play';
      case 'playfield':
        return clip.kind === 'playfield';
      case 'background':
        return clip.kind === 'background';
      default:
        return clip.kind === 'fail';
    }
  };
  let count = 0;
  for (const track of [...timeline.video, ...timeline.audio]) {
    for (const clip of track.clips as readonly (VideoClip | AudioClip)[]) if (is(clip)) count++;
  }
  return count;
}

/** The clips of an item, with video and sound apart (the failure effect has both). */
export interface ProjectMediaClips {
  video: NewClip[];
  audio: NewClip[];
}

/**
 * The clips of `item` starting at video time `at`, as a new project makes them:
 * - a song from its preview point (40 % into the song without one) to its end, or from its start;
 * - the game sound and the playfield over the whole range the time line was cut from;
 * - the background as long as the play and, for a failed play, the failure effect, as the one
 *   under the gameplay of a new project;
 * - a card as long as the rules say;
 * - the failure effect as long as the rules say, with its sound (which a link joins to it).
 *
 * `null` when the play has nothing for the item (no failure).
 */
export function projectMediaClips(
  item: ProjectMedia,
  timeline: Readonly<EditTimeline>,
  layout: Readonly<VideoLayout>,
  facts: Readonly<PlayFacts>,
  params: Readonly<ProjectMediaParams>,
  at: number,
): ProjectMediaClips | null {
  if (!projectMediaAvailable(item, facts)) return null;
  const { rules } = params;
  const { playExtent, clockRate } = timeline;
  const playMs = (playExtent.end - playExtent.start) / clockRate;
  const scene = SCENES[item];
  if (scene !== undefined) {
    const rule =
      scene === 'results'
        ? rules.outro.results
        : scene === 'playerCard'
          ? rules.intro.playerCard
          : rules.intro.beatmapCard;
    return {
      video: [
        {
          kind: 'scene',
          start: at,
          ...CLIP_DEFAULTS,
          scene,
          duration: rule.duration,
          inPoint: 0,
          transform: restingTransform(null, 0, 1),
        },
      ],
      audio: [],
    };
  }
  switch (item) {
    case 'songPreview':
    case 'songStart': {
      // osu! files write -1 (any negative) for "no preview point".
      const preview =
        facts.previewTime !== null && facts.previewTime >= 0
          ? facts.previewTime
          : 0.4 * facts.songLength;
      const inPoint = item === 'songPreview' ? preview : 0;
      return {
        video: [],
        audio: [
          {
            kind: 'song',
            start: at,
            ...AUDIO_DEFAULTS,
            volume: [],
            inPoint,
            duration: Math.max(MIN_CLIP_MS, facts.songLength - inPoint),
            speed: 'normal',
          },
        ],
      };
    }
    case 'gameplayAudio':
      return {
        video: [],
        audio: [
          {
            kind: 'gameplayAudio',
            start: at,
            ...AUDIO_DEFAULTS,
            volume: [],
            stems: { ...rules.mix.gameplay.stems },
            part: 'play',
            inPoint: playExtent.start,
            outPoint: playExtent.end,
          },
        ],
      };
    case 'playfield': {
      const playfield = layout.elements.find((element) => element.type === 'playfield');
      return {
        video: [
          {
            kind: 'playfield',
            start: at,
            ...CLIP_DEFAULTS,
            inPoint: playExtent.start,
            outPoint: playExtent.end,
            transform: restingTransform(
              playfield?.rect ?? null,
              playfield?.rotation ?? 0,
              playfield?.opacity ?? 1,
            ),
          },
        ],
        audio: [],
      };
    }
    case 'background': {
      const look = params.gameplayBackground;
      const failed = facts.play.failTime !== null;
      return {
        video: [
          {
            kind: 'background',
            start: at,
            ...CLIP_DEFAULTS,
            duration: playMs + (failed ? rules.failure.effectMs : 0),
            dim: look.dim,
            blur: look.blur,
            colour: look.colour,
            transform: restingTransform(null, 0, 1),
          },
        ],
        audio: [],
      };
    }
    default: {
      const { style, effectMs } = rules.failure;
      return {
        video: [
          {
            kind: 'fail',
            start: at,
            ...CLIP_DEFAULTS,
            style,
            duration: effectMs,
            transform: restingTransform(null, 0, 1),
          },
        ],
        audio: [
          {
            kind: 'gameplayAudio',
            start: at,
            ...AUDIO_DEFAULTS,
            volume: [],
            stems: { ...rules.mix.gameplay.stems },
            part: 'fail',
            duration: effectMs,
          },
        ],
      };
    }
  }
}
