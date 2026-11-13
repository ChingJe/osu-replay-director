/**
 * Keeping the background clips with the main track's scenes: after an edit that moved its clips
 * (`retimeBackground`), and the clip under each card (`backgroundsOfCards`). A new time line has a
 * background clip under each scene, and a scene that is made longer, shorter or switched off
 * should take its picture with it.
 */

import { copyData } from '../field-checks.ts';
import type { SceneKind } from '../scene-kinds.ts';
import type { BackgroundLook } from './build-timeline.ts';
import { clipEnd, TIME_EPSILON } from './clips.ts';
import type { EditTimeline, VideoClip } from './edit-timeline.ts';
import { MIN_CLIP_MS } from './limits.ts';
import { structureTracks } from './structure-tracks.ts';

/** How the times of one edge kind of the main track's clips changed: old time → new time. */
type Moves = ReadonlyMap<number, number>;

function movesOf(
  before: readonly VideoClip[],
  after: readonly VideoClip[],
  edgeOf: (clip: Readonly<VideoClip>) => number,
): Moves {
  const now = new Map(after.map((clip) => [clip.id, clip]));
  const moves = new Map<number, number>();
  for (const clip of before) {
    const moved = now.get(clip.id);
    if (moved !== undefined && !moves.has(edgeOf(clip))) moves.set(edgeOf(clip), edgeOf(moved));
  }
  return moves;
}

/** Where `t` goes: to the new time of the edge it is on, else by the shift of the last edge before it. */
function mapTime(t: number, moves: Moves, fallback: Moves): number {
  for (const [old, now] of moves) if (Math.abs(old - t) <= TIME_EPSILON) return now;
  let shift = 0;
  let latest = Number.NEGATIVE_INFINITY;
  for (const [old, now] of [...moves, ...fallback]) {
    if (old <= t + TIME_EPSILON && old > latest) {
      latest = old;
      shift = now - old;
    }
  }
  return t + shift;
}

/**
 * `after` with its background clips moved as the main track's clips moved from `before` to
 * `after` (the clips are told by id): an edge of a background clip on the start or end of a main
 * clip goes to that clip's new start or end, any other edge is shifted by the last edge before it.
 * `after` itself is not changed; without a background or a main track it is returned as it is.
 */
export function retimeBackground(
  before: Readonly<EditTimeline>,
  after: Readonly<EditTimeline>,
): EditTimeline {
  const structure = structureTracks(after);
  const backgroundId = structure.background;
  const mainBefore = before.video.find((track) => track.id === structure.main);
  const mainAfter = after.video.find((track) => track.id === structure.main);
  if (backgroundId === null || mainBefore === undefined || mainAfter === undefined) {
    return after as EditTimeline;
  }
  const rate = after.clockRate;
  const starts = movesOf(mainBefore.clips, mainAfter.clips, (clip) => clip.start);
  const ends = movesOf(mainBefore.clips, mainAfter.clips, (clip) => clipEnd(clip, rate));
  const result = copyData(after) as EditTimeline;
  const track = result.video.find((candidate) => candidate.id === backgroundId)!;
  for (const clip of track.clips) {
    if (clip.kind !== 'background') continue;
    const oldEnd = clip.start + clip.duration;
    clip.start = mapTime(clip.start, starts, ends);
    clip.duration = Math.max(MIN_CLIP_MS, mapTime(oldEnd, ends, starts) - clip.start);
  }
  return result;
}

/**
 * The background clip under each card of `timeline`, by the card's id: the one on the background
 * track that starts and ends with the card. A card without one is not in the map.
 */
export function backgroundsOfCards(timeline: Readonly<EditTimeline>): Map<string, string> {
  const structure = structureTracks(timeline);
  const pictures = timeline.video.find((track) => track.id === structure.background);
  const main = timeline.video.find((track) => track.id === structure.main);
  const found = new Map<string, string>();
  if (pictures === undefined || main === undefined) return found;
  for (const card of main.clips) {
    if (card.kind !== 'scene') continue;
    const end = clipEnd(card, timeline.clockRate);
    const twin = pictures.clips.find(
      (clip) =>
        clip.kind === 'background' &&
        Math.abs(clip.start - card.start) <= TIME_EPSILON &&
        Math.abs(clipEnd(clip, timeline.clockRate) - end) <= TIME_EPSILON,
    );
    if (twin !== undefined) found.set(card.id, twin.id);
  }
  return found;
}

/**
 * `timeline` with the background clip under each card set to what `looks` says for that card's
 * scene (dim, blur and colour): what a layout preset's card templates start their backgrounds
 * with. Cards without a background clip of their own are skipped; nothing else changes.
 */
export function withCardBackgrounds(
  timeline: Readonly<EditTimeline>,
  looks: Readonly<Record<SceneKind, Readonly<BackgroundLook>>>,
): EditTimeline {
  const twins = backgroundsOfCards(timeline);
  const result = copyData(timeline) as EditTimeline;
  const main = result.video.find((track) => track.id === structureTracks(result).main);
  const pictures = result.video.find((track) => track.id === structureTracks(result).background);
  if (main === undefined || pictures === undefined) return result;
  for (const card of main.clips) {
    if (card.kind !== 'scene') continue;
    const twin = pictures.clips.find((clip) => clip.id === twins.get(card.id));
    if (twin?.kind !== 'background') continue;
    const look = looks[card.scene];
    twin.dim = look.dim;
    twin.blur = look.blur;
    twin.colour = look.colour;
  }
  return result;
}
