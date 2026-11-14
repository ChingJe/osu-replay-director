/**
 * The files of the user as items to put on the time line (`placeMedia`): a picture or a video that
 * the layout already shows as an element, and a sound file. An item says what to play and for how
 * long; `fileMediaClips` makes its clips the way a video editor puts a file on the time line: the
 * picture once, and one sound clip for each sound track chosen. `placeMedia` (ops/place-media.ts)
 * finds their tracks.
 */

import type { AssetRef } from '../asset-refs.ts';
import type { PlacedElement, VideoLayout } from '../layout/layout.ts';
import type { SoundChoice } from '../media/inspection.ts';
import { AUDIO_DEFAULTS, CLIP_DEFAULTS, restingTransform } from './element-tracks.ts';
import type { NewClip } from './ops/timeline-edit.ts';
import type { ProjectMedia, ProjectMediaParams } from './project-media.ts';
import type { SceneKind } from '../scene-kinds.ts';

/**
 * One sound clip of a file: the sound track `stream` (from 0), or, with `streams`, those tracks
 * mixed together as one clip (at least two, `stream` being the first).
 */
export interface SoundPick {
  readonly stream: number;
  readonly streams?: readonly number[];
}

/**
 * The sound clips a choice of sound tracks makes: one for each track, or a single one that mixes
 * them when the choice says so and has two tracks or more; none for no track.
 */
export function soundPicks(choice: SoundChoice): SoundPick[] {
  const tracks = [...choice.tracks];
  if (tracks.length === 0) return [];
  if (choice.mix && tracks.length >= 2) return [{ stream: tracks[0]!, streams: tracks }];
  return tracks.map((stream) => ({ stream }));
}

/** What `placeMedia` puts on the time line. */
export type MediaItem =
  /** The project's own media: a card, the song, the play, the background, the failure effect. */
  | { kind: 'project'; item: ProjectMedia }
  /**
   * A picture or video element of the layout (added before the edit): its clip plays `duration`
   * ms of the file from `inPoint`, and each of `sounds` is a clip of the video's sound.
   */
  | {
      kind: 'element';
      elementId: string;
      inPoint: number;
      duration: number;
      sounds: readonly SoundPick[];
    }
  /** A sound file: each of `sounds` is a clip of it. */
  | {
      kind: 'sound';
      asset: AssetRef;
      inPoint: number;
      duration: number;
      sounds: readonly SoundPick[];
    };

/** What `placeMedia` takes: what the project's own media take, and whether the end card follows. */
export interface PlaceParams extends ProjectMediaParams {
  /**
   * When a file put on the time line makes the video longer, the card the video ended with is
   * lengthened to the new end, with what is linked to it (the project's own media never do).
   */
  extendEndCard: boolean;
}

/** What a placing did besides putting clips on tracks, for the notice that tells the user. */
export interface PlaceNotes {
  /** Where the clips went, as `V3` or `A2 (new track)`, in the order they were placed. */
  where: string[];
  /** The track the clips were dropped on was busy, locked or of the wrong kind: they went elsewhere. */
  pointedBusy: boolean;
  /** The clips were cut short at the longest video. */
  trimmedAtMax: boolean;
  /** Sound tracks (their numbers, from 0) not placed: the time line has no room for another audio track. */
  skippedSounds: number[];
  /** How many sound clips were placed. */
  soundClips: number;
  /** The card that ended the video was lengthened, from and to (video ms); null when none was. */
  cardExtended: { scene: SceneKind; from: number; to: number } | null;
  /** Why the card that ended the video could not be lengthened (a locked track…); null otherwise. */
  cardKept: string | null;
}

/** The clips of an item made and grouped: all the pictures, and the sound clips of each track. */
export interface FileMediaClips {
  video: NewClip[];
  audio: NewClip[][];
}

/** A sound clip of `source` for `pick`. */
function soundClip(
  pick: SoundPick,
  source: Extract<NewClip, { kind: 'media' }>['source'],
  start: number,
  inPoint: number,
  duration: number,
): NewClip {
  return {
    kind: 'media',
    start,
    ...AUDIO_DEFAULTS,
    volume: [],
    source,
    inPoint,
    duration,
    stream: pick.stream,
    ...(pick.streams === undefined ? {} : { streams: [...pick.streams] }),
    loop: false,
  };
}

/**
 * The clips of a picture, video or sound file starting at video time `at`. A picture or video
 * is one clip that shows the element as the layout has it; a sound is a clip for each track.
 * `null` when the layout has no such element.
 */
export function fileMediaClips(
  item: Exclude<MediaItem, { kind: 'project' }>,
  layout: Readonly<VideoLayout>,
  at: number,
): FileMediaClips | null {
  if (item.kind === 'sound') {
    const source = { kind: 'asset' as const, asset: item.asset };
    return {
      video: [],
      audio: item.sounds.map((pick) => [soundClip(pick, source, at, item.inPoint, item.duration)]),
    };
  }
  const element: PlacedElement | undefined = layout.elements.find(
    (entry) => entry.id === item.elementId,
  );
  if (element === undefined) return null;
  const source = { kind: 'element' as const, elementId: item.elementId };
  return {
    video: [
      {
        kind: 'element',
        start: at,
        ...CLIP_DEFAULTS,
        elementId: item.elementId,
        duration: item.duration,
        replay: null,
        media: { inPoint: item.inPoint },
        transform: restingTransform(element.rect, element.rotation, element.opacity),
      },
    ],
    audio: item.sounds.map((pick) => [soundClip(pick, source, at, item.inPoint, item.duration)]),
  };
}
