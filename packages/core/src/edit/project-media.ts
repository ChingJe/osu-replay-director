/**
 * The project's own media: what a time line is made of that is not a file of the user: the song,
 * the sound of the play, the play itself, the beatmap's background, the cards and the failure
 * effect. Each is an item that can be put on the time line (again, after it was deleted, or a
 * second time), as a video editor's project panel offers its clips. `projectMediaClips` makes the
 * clips of an item the way a new project makes them; `placeMedia` (ops/place-media.ts) finds
 * their tracks.
 *
 * Media put back are bare, like a clip dragged from a video editor's project panel: no rule
 * transitions, no song fades and no background under a card are added, and nothing is aligned to
 * the clips around them. Only the failure effect and its sound come linked to each other, like a
 * media file with its own sound.
 */

import type { SceneKind } from '../scene-kinds.ts';
import { playedSamples } from '../storyboard/parts.ts';
import type { StoryboardPart } from '../storyboard/parts.ts';
import type { SceneChoice } from '../style-packs/scene-styles.ts';
import type { BackgroundLook } from './build-timeline.ts';
import { clipEnd, TIME_EPSILON } from './clips.ts';
import type {
  AudioClip,
  EditTimeline,
  PlayfieldClip,
  PlayfieldLook,
  VideoClip,
} from './edit-timeline.ts';
import {
  backgroundClip,
  failClip,
  gameplayAudioClip,
  playfieldClip,
  previewPoint,
  sceneClip,
  songClip,
  storyboardAudioClip,
  storyboardClip,
} from './media-clips.ts';
import { newElementSkin } from './clip-skins.ts';
import { elementCategory } from './element-look.ts';
import { MIN_CLIP_MS } from './limits.ts';
import { linkOf } from './links.ts';
import { clipAt } from './plan/presence.ts';
import type { NewClip } from './ops/timeline-edit.ts';
import { playfieldClipsOf } from './playfield-look.ts';
import { extentOf, factsOf, playsOf, soundExtentOf, withLeftPlay } from './plays.ts';
import type { PlaysFacts } from './plays.ts';
import { stepOfClip } from './replay.ts';
import type { PlayfieldSeed } from './playfield-look.ts';
import type { TimelineRules } from './rules.ts';
import { leftPlayOf } from './two-plays-sides.ts';

/** The items of the project's own media, in the order the Media tab lists them. */
export const PROJECT_MEDIA = [
  'songPreview',
  'songStart',
  'gameplayAudio',
  'playfield',
  'background',
  'storyboard',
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
  storyboard: 'Beatmap storyboard',
  failure: 'Failure effect',
  playerCard: 'Player card',
  beatmapCard: 'Beatmap card',
  results: 'Results card',
});

/** What a new clip of an item takes besides the play: the time line rules, and the gameplay's background. */
export interface ProjectMediaParams {
  /** The cards' lengths, the failure effect's length. */
  rules: Readonly<TimelineRules>;
  /** The look a new card of each kind takes (see `cardLooksOf`). */
  cards: Readonly<Record<SceneKind, Readonly<SceneChoice>>>;
  /** How the background clip under the gameplay starts out. */
  gameplayBackground: Readonly<BackgroundLook>;
}

/**
 * The kind of track a clip goes on, by what is on it: the tracks of one sort are kept apart from
 * the others, as a new project keeps the cards, the play and the background on tracks of their
 * own. The failure effect is of the playfield's sort (a new project has it after the play on that
 * track), its sound of the game sound's; the storyboard's sounds are of a sort of their own. `overlay` and `sound` are the user's: a picture, a video
 * or a text of the layout's own category (`overlays`), and the sound of a file. The
 * beatmap's video is a clip of an element like those, but is kept on a track of its own under the
 * play (`beatmapVideo`, which only a placing of it asks for: a clip does not tell it).
 */
export type MediaSort =
  | 'card'
  | 'playfield'
  | 'background'
  | 'storyboard'
  | 'storyboardFront'
  | 'storyboardSound'
  | 'beatmapVideo'
  | 'song'
  | 'gameplay'
  | 'overlay'
  | 'sound';

/**
 * The sort of a clip; null for a clip that is no media (an element of the skin's HUD or a
 * built-in info element). An element clip's sort is the category of its look.
 */
export function mediaSortOf(clip: Readonly<VideoClip | AudioClip>): MediaSort | null {
  switch (clip.kind) {
    case 'scene':
      return 'card';
    case 'playfield':
    case 'fail':
      return 'playfield';
    case 'background':
      return 'background';
    case 'storyboard':
      return clip.part === 'front' ? 'storyboardFront' : 'storyboard';
    case 'song':
      return 'song';
    case 'gameplayAudio':
      return 'gameplay';
    case 'media':
      return 'sound';
    case 'storyboardAudio':
      return 'storyboardSound';
    case 'element':
      return elementCategory(clip) === 'overlays' ? 'overlay' : null;
  }
}

/** Whether an item is picture or sound: the kind of track a drag of it may be dropped on. */
export function projectMediaLane(item: ProjectMedia): 'video' | 'audio' {
  return item === 'songPreview' || item === 'songStart' || item === 'gameplayAudio'
    ? 'audio'
    : 'video';
}

/**
 * Whether the play has what the item shows: the failure effect is only of a play that failed, the
 * storyboard only of a beatmap whose storyboard draws something or plays a sample, the card of a
 * player only of a video of one.
 */
export function projectMediaAvailable(
  item: ProjectMedia,
  { first: facts, others }: PlaysFacts,
): boolean {
  if (item === 'playerCard') return others.length === 0;
  if (item === 'storyboard') {
    return (
      facts.storyboard?.back === true ||
      facts.storyboard?.front === true ||
      playedSamples(facts.storyboard, facts.storyboardFailing).length > 0
    );
  }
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
      case 'storyboard':
        // One placing is one use: a front clip linked to a clip behind the objects is not another,
        // nor a sound clip linked to a picture of the storyboard.
        if (clip.kind === 'storyboardAudio') return !linkedToStoryboard(timeline, clip.id, true);
        return (
          clip.kind === 'storyboard' &&
          (clip.part !== 'front' || !linkedToStoryboard(timeline, clip.id, false))
        );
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

/**
 * Whether the clip `id` is linked to a storyboard clip of the part behind the objects, or, with
 * `front`, of either part.
 */
function linkedToStoryboard(timeline: Readonly<EditTimeline>, id: string, front: boolean): boolean {
  const link = linkOf(timeline, id);
  if (link === undefined) return false;
  return timeline.video.some((track) =>
    track.clips.some(
      (clip) =>
        link.clips.includes(clip.id) &&
        clip.kind === 'storyboard' &&
        (front || clip.part !== 'front'),
    ),
  );
}

/**
 * The skin the storyboard's sounds put in at video time `at` fall back to: that of the game sound
 * heard there (the first enabled play sound covering `at` on a track that is not muted), else
 * `fallback`.
 */
function heardSkin(timeline: Readonly<EditTimeline>, at: number, fallback: string): string {
  for (const track of timeline.audio) {
    if (track.muted) continue;
    for (const clip of track.clips) {
      if (clip.disabled || clip.kind !== 'gameplayAudio' || clip.part !== 'play') continue;
      if (at < clip.start - TIME_EPSILON || at >= clipEnd(clip, timeline.clockRate)) continue;
      if (clip.skinId !== undefined) return clip.skinId;
    }
  }
  return fallback;
}

/**
 * The look of the playfield clip a clip put in at video time `at` follows: the one that ends
 * last at or before `at` (the first met of several that end together); null when no playfield
 * clip ends there.
 */
function followedLook(
  timeline: Readonly<EditTimeline>,
  at: number,
): Readonly<PlayfieldLook> | null {
  let found: PlayfieldClip | null = null;
  let foundEnd = Number.NEGATIVE_INFINITY;
  for (const clip of playfieldClipsOf(timeline)) {
    const end = clipEnd(clip, timeline.clockRate);
    if (end <= at + TIME_EPSILON && end > foundEnd + TIME_EPSILON) {
      found = clip;
      foundEnd = end;
    }
  }
  return found?.look ?? null;
}

/** The clips of an item, with video and sound apart (the failure effect has both). */
export interface ProjectMediaClips {
  video: NewClip[];
  audio: NewClip[];
}

/**
 * What a storyboard put at video time `at` starts from: the beatmap time of the play shown there
 * (the lowest enabled playfield clip on an enabled track) and the dim of the background seen under
 * it (the topmost enabled background clip below that playfield, or of all when no play is there);
 * null for what nothing there gives.
 */
function storyboardStart(
  timeline: Readonly<EditTimeline>,
  at: number,
): { inPoint: number | null; dim: number | null } {
  let inPoint: number | null = null;
  let dim: number | null = null;
  for (const track of timeline.video) {
    if (track.disabled) continue;
    const clip = clipAt(track, timeline.clockRate, at);
    if (clip?.kind === 'playfield') {
      inPoint = clip.inPoint + (at - clip.start) * timeline.clockRate;
      // Backgrounds above the play are not the one under it.
      break;
    }
    if (clip?.kind === 'background') dim = clip.dim;
  }
  return { inPoint, dim };
}

/**
 * How long the plays of `timeline` last in the video, ms, from the first start to the last end,
 * each failed one with `effectMs` after it.
 */
export function playsLength(
  timeline: Pick<EditTimeline, 'playExtent' | 'others' | 'clockRate'>,
  facts: PlaysFacts,
  effectMs: number,
): number {
  const plays = playsOf(timeline).map((play) => ({
    ...extentOf(timeline, play),
    failed: factsOf(facts, play).play.failTime !== null,
  }));
  const start = Math.min(...plays.map((play) => play.start));
  return Math.max(
    ...plays.map(({ end, failed }) => (end - start) / timeline.clockRate + (failed ? effectMs : 0)),
  );
}

/**
 * The clips of `item` starting at video time `at`, as a new project makes them:
 * - a song from its preview point (40 % into the song without one) to its end, or from its start;
 * - the game sound and the playfield over the whole range each has something to read in;
 * - the storyboard as long as the background (the failure effect included), at the beatmap time
 *   of the play shown at `at` and with the dim of the background there (else from the play's start,
 *   dimmed as a new background is): a clip for each part that draws something and, when it plays
 *   samples, one for its sounds, in the skin of the game sound heard at `at` (else the seed's);
 * - the background as long as the plays and, for a failed play, the failure effect, as the one
 *   under the gameplay of a new project;
 * - a card as long as the rules say;
 * - the failure effect as long as the rules say, with its sound (which a link joins to it).
 *
 * A card takes its look from `params`; the playfield and the game sound take `seed`.
 *
 * `null` when the play has nothing for the item (no failure).
 */
export function projectMediaClips(
  item: ProjectMedia,
  timeline: Readonly<EditTimeline>,
  plays: PlaysFacts,
  params: Readonly<ProjectMediaParams>,
  at: number,
  seed: Readonly<PlayfieldSeed>,
): ProjectMediaClips | null {
  const { first: facts } = plays;
  if (!projectMediaAvailable(item, plays)) return null;
  const { rules } = params;
  const { playExtent } = timeline;
  const scene = SCENES[item];
  if (scene !== undefined) {
    const rule =
      scene === 'results'
        ? rules.outro.results
        : scene === 'playerCard'
          ? rules.intro.playerCard
          : rules.intro.beatmapCard;
    const look = params.cards[scene];
    const options = withLeftPlay(look.options, leftPlayOf(timeline));
    const card = sceneClip(scene, { ...look, options }, at, rule.duration);
    const results = {
      ...card,
      finalTag: true as const,
      replay: { inPoint: stepOfClip(timeline, card) },
    };
    return { video: [scene === 'results' ? results : card], audio: [] };
  }
  switch (item) {
    case 'songPreview':
    case 'songStart': {
      const inPoint = item === 'songPreview' ? previewPoint(facts) : 0;
      return {
        video: [],
        audio: [songClip(at, inPoint, Math.max(MIN_CLIP_MS, facts.songLength - inPoint), 'normal')],
      };
    }
    case 'gameplayAudio': {
      const heard = soundExtentOf(timeline, 1);
      return {
        video: [],
        audio: [
          gameplayAudioClip(
            at,
            { part: 'play', inPoint: heard.start, outPoint: heard.end },
            rules.mix.gameplay.stems,
            seed.ignoreBeatmapHitsounds,
            seed.look.skinId,
          ),
        ],
      };
    }
    case 'playfield':
      return {
        video: [playfieldClip(at, playExtent.start, playExtent.end, seed.look)],
        audio: [],
      };
    case 'background':
      return {
        video: [
          backgroundClip(
            at,
            playsLength(timeline, plays, rules.failure.effectMs),
            params.gameplayBackground,
          ),
        ],
        audio: [],
      };
    case 'storyboard': {
      const under = storyboardStart(timeline, at);
      const duration = playsLength(timeline, plays, rules.failure.effectMs);
      const inPoint = under.inPoint ?? playExtent.start;
      // A storyboard that asks for the skin's pictures draws them with the skin of the playfield
      // clip under it, as a skin element put there does.
      const skin =
        facts.storyboard?.skinSprites === true ? newElementSkin(timeline, at, 1, seed.look) : null;
      // Each part with something to draw: the front one starts as the one behind does.
      const part = (drawn: StoryboardPart): NewClip =>
        storyboardClip(
          at,
          duration,
          inPoint,
          under.dim ?? params.gameplayBackground.dim,
          drawn,
          skin,
        );
      const video: NewClip[] = [];
      if (facts.storyboard?.back === true) video.push(part('back'));
      if (facts.storyboard?.front === true) video.push(part('front'));
      // The sounds keep time with the pictures.
      const audio: NewClip[] =
        playedSamples(facts.storyboard, facts.storyboardFailing).length > 0
          ? [storyboardAudioClip(at, duration, inPoint, heardSkin(timeline, at, seed.look.skinId))]
          : [];
      return { video, audio };
    }
    default: {
      const { effectMs } = rules.failure;
      // The effect draws its play as the playfield clip it follows does.
      const look = followedLook(timeline, at) ?? seed.look;
      return {
        video: [failClip(at, effectMs, look)],
        audio: [
          gameplayAudioClip(
            at,
            { part: 'fail', duration: effectMs },
            rules.mix.gameplay.stems,
            seed.ignoreBeatmapHitsounds,
            look.skinId,
          ),
        ],
      };
    }
  }
}
