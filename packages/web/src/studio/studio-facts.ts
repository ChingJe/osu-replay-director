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

interface PlayShown {
  /** Video ms. */
  readonly start: number;
  readonly end: number;
  /** The moment of the play it starts with, beatmap ms. */
  readonly from: number;
  /** How much of the play is in the video, video ms. */
  readonly length: number;
}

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

const looks = new WeakMap<EditTimeline, readonly ElementLook[]>();

function elementsOf(timeline: EditTimeline): readonly ElementLook[] {
  const known = looks.get(timeline);
  if (known !== undefined) return known;
  const withPlayer = new Set(clipsShowingPlayer(timeline, currentStyles()).map(({ id }) => id));
  const found = timeline.video
    .flatMap((track) => track.clips)
    .filter((clip) => clip.kind === 'element' || clip.kind === 'scene')
    .map((clip) => ({
      id: clip.id,
      style: clip.styleId,
      position: JSON.stringify(clip.transform.position),
      accent: clip.theme.accent,
      player: withPlayer.has(clip.id) ? playerShown(clip) : null,
    }));
  looks.set(timeline, found);
  return found;
}

export function studioFacts(
  { timeline, selected }: Pick<StudioState, 'timeline' | 'selected'>,
  platforms: PlatformAreas,
  playhead: number,
  frameMs: number,
): StudioFacts {
  const at = onFrame(playhead, frameMs);
  return {
    shape: shapeOf(timeline),
    platforms,
    playhead,
    canStart: videoEndsRefusal(timeline, at, 'start', frameMs) === null,
    canEnd: videoEndsRefusal(timeline, at, 'end', frameMs) === null,
    play: playShown(timeline),
    elements: elementsOf(timeline),
    selected: selected.clips,
  };
}
