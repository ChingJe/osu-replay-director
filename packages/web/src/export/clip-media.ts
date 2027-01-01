import { flagValue, jobAssetHashes } from '@ord/core';
import type { SceneData, WidgetSources } from '@ord/core';
import {
  MEDIA_ELEMENT_TYPES,
  clipOfPlay,
  elementClipFile,
  playOf,
  playsRead,
} from '@ord/core/edit';
import type { ClipLayer, EditTimeline, PerPlay } from '@ord/core/edit';
import { picturesOf } from '../project/website-needs.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';
import { avatarOf, pictureKey } from '../render/media/pictures.ts';
import type { MediaNeed } from '../render/media/asset-media.ts';

/** The files a clip shows. */
export interface ClipMedia {
  /** The file of a picture or video clip, and whether it loops; null for any other clip. */
  readonly file: Pick<MediaNeed, 'file' | 'loop'> | null;
  /** The files another clip shows in what it draws: a player's picture, an option of its style. */
  readonly pictures: readonly string[];
  /** Which of the website's pictures it draws. */
  readonly website: readonly (keyof WebsitePictures)[];
}

/** The website's pictures a video has, by what draws them (the keys the window's media has them under). */
export interface WebsitePictures {
  /** The player's profile picture. */
  readonly player: readonly string[];
  /** The profile pictures of a leaderboard's rows. */
  readonly rows: readonly string[];
  /** The covers and badges of a card. */
  readonly card: readonly string[];
}

export function websitePicturesOf(
  sources: Readonly<WidgetSources> | null,
  scenes: Readonly<SceneData> | null,
): WebsitePictures {
  const player = avatarOf(sources, sources?.player?.userId);
  return {
    player: player === null ? [] : [pictureKey(player)],
    rows: (sources?.avatars ?? []).map(({ sha256 }) => pictureKey(sha256)),
    card: Object.values(scenes?.pictures ?? {}).map(pictureKey),
  };
}

/** What each clip of `timeline` shows of the library and the website, by clip id; a clip that shows nothing is not in it. */
export function mediaSources(timeline: EditTimeline): ReadonlyMap<string, ClipMedia> {
  const styles = currentStyles();
  const sources = new Map<string, ClipMedia>();
  for (const track of timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind === 'element' && MEDIA_ELEMENT_TYPES.includes(clip.type)) {
        const file = elementClipFile(clip, styles);
        if (file === null) continue;
        sources.set(clip.id, {
          file: { file, loop: clip.options.loop === true },
          pictures: [],
          website: [],
        });
      } else if (clip.kind === 'element' || clip.kind === 'scene') {
        const pictures = [...jobAssetHashes({ clips: [clip] }, styles)];
        const shown = playsRead(clip).map((play) => clipOfPlay(clip, play) as typeof clip);
        const reads = shown.map(picturesOf);
        const player = reads.some((of) => of.player);
        const rows = reads.some((of) => of.rows);
        const website: ClipMedia['website'] = [
          ...(player ? (['player'] as const) : []),
          ...(rows ? (['rows'] as const) : []),
          ...(clip.kind === 'scene' ? (['card'] as const) : []),
        ];
        if (pictures.length + website.length > 0) {
          sources.set(clip.id, { file: null, pictures, website });
        }
      }
    }
  }
  return sources;
}

/**
 * The frames the layers of `plans` show of `sources`, at the times the layers give: of the picture
 * and video clips' own files, and of the pictures inside other clips (with those of `website`, by
 * play).
 */
export function mediaNeeds(
  sources: ReadonlyMap<string, ClipMedia>,
  plans: readonly (readonly ClipLayer[])[],
  website: PerPlay<WebsitePictures>,
): { files: MediaNeed[]; pictures: MediaNeed[] } {
  const files: MediaNeed[] = [];
  const pictures: MediaNeed[] = [];
  for (const layers of plans) {
    for (const layer of layers) {
      if (layer.kind !== 'element' && layer.kind !== 'scene') continue;
      if (layer.kind === 'element' && layer.offline !== null) continue;
      const source = sources.get(layer.clipId);
      if (source === undefined) continue;
      const clip = layer.clipId;
      const time = layer.kind === 'scene' ? layer.sceneTime : layer.clock;
      if (source.file !== null) files.push({ ...source.file, clip, time });
      const plays = layer.sides === undefined ? [playOf(layer)] : layer.sides.map(playOf);
      const own = plays.flatMap((play) => source.website.flatMap((of) => website.of(play)[of]));
      const drawn = [...source.pictures, ...own];
      for (const file of drawn) pictures.push({ file, loop: false, clip, time });
    }
  }
  return { files, pictures };
}

/**
 * The countries whose flags the frames of `timeline` may draw: those of the plays' players and
 * those typed into clips.
 */
export function flagCodesOf(
  timeline: EditTimeline,
  players: readonly ({ readonly countryCode: string | null } | null | undefined)[],
): string[] {
  const typed = timeline.video.flatMap((track) =>
    track.clips.flatMap((clip) => [
      'player' in clip ? clip.player?.country : undefined,
      'secondPlayer' in clip ? clip.secondPlayer?.country : undefined,
    ]),
  );
  const codes = [...players.map((player) => player?.countryCode), ...typed];
  return [...new Set(codes.filter((code) => flagValue(code) !== null) as string[])];
}
