import { clipEnd } from './clips.ts';
import type {
  FailClip,
  GameplayAudioClip,
  GameStems,
  Link,
  PlayfieldClip,
  PlayfieldLook,
} from './edit-timeline.ts';
import { failClip, gameplayAudioClip, playfieldClip } from './media-clips.ts';
import { playEnd } from './play-facts.ts';
import type { PlayExtent } from './play-facts.ts';
import type { PlayfieldSeed } from './playfield-look.ts';

/** The whole of `play` from video time `at`, and for a failed play the failure effect after it. */
export function playPictures(
  play: Readonly<PlayExtent>,
  at: number,
  effectMs: number,
  look: Readonly<PlayfieldLook>,
): { field: Omit<PlayfieldClip, 'id'>; fail: Omit<FailClip, 'id'> | null } {
  const field = playfieldClip(at, play.start, playEnd(play), look);
  const end = clipEnd({ ...field, id: '' }, play.clockRate);
  return { field, fail: play.failTime === null ? null : failClip(end, effectMs, look) };
}

/** The game sound of a picture of `playPictures`. */
export function soundOfPlay(
  picture: Readonly<PlayfieldClip | FailClip>,
  stems: Readonly<GameStems>,
  seed: Readonly<PlayfieldSeed>,
): Omit<GameplayAudioClip, 'id'> {
  const part =
    picture.kind === 'playfield'
      ? { part: 'play' as const, inPoint: picture.inPoint, outPoint: picture.outPoint }
      : { part: 'fail' as const, duration: picture.duration };
  return gameplayAudioClip(
    picture.start,
    part,
    stems,
    seed.ignoreBeatmapHitsounds,
    seed.look.skinId,
  );
}

/** The link of a clip and what goes with it in a new time line. */
export function linkOfNew(
  video: { readonly id: string },
  ...others: readonly { readonly id: string }[]
): Link {
  const clips = [video.id, ...others.map(({ id }) => id)].sort();
  return { id: `link-${video.id}`, clips, fadesLinked: true };
}

export function sortLinksById(links: Link[]): void {
  links.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
