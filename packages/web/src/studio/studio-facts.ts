import { isChosenPicture } from '@ord/core';
import type { FrameShape } from '@ord/core';
import {
  clipEnd,
  clipsShowingPlayer,
  playfieldClipsOf,
  shapeOf,
  videoEndsRefusal,
} from '@ord/core/edit';
import type { EditTimeline, ElementClip, SceneClip } from '@ord/core/edit';
import type { PlatformAreas } from '../geometry/platform-areas.ts';
import type { StudioState } from '../project/studio-state.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';
import { onFrame } from './timeline/axis.ts';

/** What the studio shows, for the steps of a tutorial. */
export interface StudioFacts {
  readonly shape: FrameShape;
  readonly platforms: PlatformAreas;
  /** Video ms. */
  readonly playhead: number;
  /** Whether the video can be made to start, or end, at the playhead. */
  readonly canStart: boolean;
  readonly canEnd: boolean;
  /** The razor is the timeline's tool. */
  readonly razor: boolean;
  /** The clips of the play, in time order. */
  readonly pieces: readonly Piece[];
  /** At how many of the cuts between the pieces every track is cut. */
  readonly cuts: number;
  /** What the video shows of the play; null without gameplay. */
  readonly play: PlayShown | null;
  readonly elements: readonly ElementLook[];
  /** The ids of the clips selected. */
  readonly selected: readonly string[];
}

/** An element or a card of the timeline, and what of its look a step changes. */
interface ElementLook {
  readonly id: string;
  readonly style: string;
  readonly position: string;
  readonly accent: string;
  /** What it shows of the player; null when it shows nothing of them. */
  readonly player: PlayerShown | null;
}

/** The clip's own values; null where it follows the replay and the website. */
interface PlayerShown {
  readonly name: string | null;
  readonly picture: string | null;
  /** Where the picture is in its frame, and how far it is zoomed in. */
  readonly place: string | null;
  readonly zoom: number | null;
}

/** `of`, worked out once for each timeline: the steps ask at every frame. */
function perTimeline<T>(of: (timeline: EditTimeline) => T): (timeline: EditTimeline) => T {
  const known = new WeakMap<EditTimeline, { readonly value: T }>();
  return (timeline) => {
    let kept = known.get(timeline);
    if (kept === undefined) {
      kept = { value: of(timeline) };
      known.set(timeline, kept);
    }
    return kept.value;
  };
}

function playerShown({ player }: ElementClip | SceneClip): PlayerShown {
  const { name, avatar } = player ?? {};
  const chosen = isChosenPicture(avatar) ? avatar : null;
  return {
    name: name ?? null,
    picture: chosen?.asset.sha256 ?? null,
    place: chosen && `${chosen.frame.x},${chosen.frame.y}`,
    zoom: chosen?.frame.scale ?? null,
  };
}

/** Video ms. */
interface Piece {
  readonly id: string;
  readonly start: number;
  readonly end: number;
}

interface PlayShown {
  /** Video ms. */
  readonly start: number;
  readonly end: number;
  /** The moment of the play it starts with, beatmap ms. */
  readonly from: number;
  /** How much of the play is in the video, video ms. */
  readonly length: number;
}

/** Times closer than this are the same, ms. */
const CLOSE_MS = 0.5;

const pieces = perTimeline((timeline): readonly Piece[] =>
  playfieldClipsOf(timeline)
    .map((clip) => ({
      id: clip.id,
      start: clip.start,
      end: clipEnd(clip, timeline.clockRate),
    }))
    .toSorted((a, b) => a.start - b.start),
);

const cuts = perTimeline((timeline): number => {
  const clips = [
    ...timeline.video.flatMap((track) => track.clips),
    ...timeline.audio.flatMap((track) => track.clips),
  ];
  const crossed = (at: number): boolean =>
    clips.some(
      (clip) => clip.start < at - CLOSE_MS && clipEnd(clip, timeline.clockRate) > at + CLOSE_MS,
    );
  return pieces(timeline)
    .slice(1)
    .filter(({ start }) => !crossed(start)).length;
});

function playShown(timeline: EditTimeline): PlayShown | null {
  const clips = playfieldClipsOf(timeline).toSorted((a, b) => a.start - b.start);
  const [first] = clips;
  if (first === undefined) return null;
  const ends = clips.map((clip) => clipEnd(clip, timeline.clockRate));
  return {
    start: first.start,
    end: Math.max(...ends),
    from: first.inPoint,
    length: clips.reduce((sum, clip, i) => sum + ends[i]! - clip.start, 0),
  };
}

const elementsOf = perTimeline((timeline): readonly ElementLook[] => {
  const withPlayer = new Set(clipsShowingPlayer(timeline, currentStyles()).map(({ id }) => id));
  return timeline.video
    .flatMap((track) => track.clips)
    .filter((clip) => clip.kind === 'element' || clip.kind === 'scene')
    .map((clip) => ({
      id: clip.id,
      style: clip.styleId,
      position: JSON.stringify(clip.transform.position),
      accent: clip.theme.accent,
      player: withPlayer.has(clip.id) ? playerShown(clip) : null,
    }));
});

export function studioFacts(
  { timeline, selected }: Pick<StudioState, 'timeline' | 'selected'>,
  view: Pick<StudioFacts, 'platforms' | 'playhead' | 'razor'> & { readonly frameMs: number },
): StudioFacts {
  const { frameMs, ...shown } = view;
  const at = onFrame(shown.playhead, frameMs);
  return {
    shape: shapeOf(timeline),
    ...shown,
    canStart: videoEndsRefusal(timeline, at, 'start', frameMs) === null,
    canEnd: videoEndsRefusal(timeline, at, 'end', frameMs) === null,
    pieces: pieces(timeline),
    cuts: cuts(timeline),
    play: playShown(timeline),
    elements: elementsOf(timeline),
    selected: selected.clips,
  };
}
