/** What the video of a job is drawn without because the osu! website did not give it, for the user. */

import {
  beatmapFieldsOf,
  playerFieldsOf,
  resolveStyle,
  rowIdOfScore,
  shownPictureReads,
  writesToken,
} from '@ord/core';
import type {
  BoardOwner,
  ExportBoard,
  ExportOnline,
  OsuUserSummary,
  PlayerField,
  StyleRegistry,
} from '@ord/core';
import { styledClipsOf } from '@ord/core/edit';
import type { EditTimeline, ElementClip, SceneClip } from '@ord/core/edit';
import type { OnlineReads } from '../playback/online-play.ts';
import { isLost } from '../playback/play-website.ts';
import { INCOMPLETE_LEADERBOARD_MESSAGE } from '../playback/widget-sources.ts';
import { currentStyles, packSourceOf } from '../render/pack/installed-packs.ts';

const failed = (what: string, requests = 'its request'): string =>
  `${what} missing: ${requests} to the osu! website failed.`;

const MISSING_BOARD = failed('The leaderboard is', 'its requests');
const MISSING_PLAYER = failed('The player’s data is');
const MISSING_TOP_PLAYS = failed('The player’s best scores are', 'their request');
const MISSING_BEATMAP = failed('The beatmap’s data is');
const MISSING_AVATARS =
  'Some profile pictures could not be downloaded: drawn with the players’ initials.';
const MISSING_CARD_PICTURES =
  'Some covers or badges could not be downloaded: the cards are drawn without them.';

/** What became of what a job asked for: the job itself does not say why it has nothing. */
export interface JobReads extends OnlineReads {
  /** The addresses of the pictures that could not be had. */
  readonly lostPictures: ReadonlySet<string>;
}

/** What of a job its lacks are told from. */
export interface LackingJob {
  readonly timeline: Readonly<EditTimeline>;
  readonly online: Readonly<ExportOnline>;
  /** The beatmap's page on the website as the job's texts write it; empty when it is not known. */
  readonly page: string;
}

type StyledClip = ElementClip | SceneClip;

/** The fields whose own values are put on the website's instead of in place of them. */
const ADDED_TO: ReadonlySet<PlayerField> = new Set(['badges', 'monthly']);
/** The fields that are not of the website's profile. */
const OF_THE_PLAY: ReadonlySet<PlayerField> = new Set(['name', 'place']);

const ownerOf = (clip: StyledClip): BoardOwner => ({
  type: clip.kind === 'scene' ? clip.scene : clip.type,
  styleId: clip.styleId,
  options: clip.options,
});

function drawnClips(timeline: Readonly<EditTimeline>): StyledClip[] {
  const video = timeline.video.filter((track) => !track.disabled);
  return styledClipsOf({ video }).filter((clip) => !clip.disabled);
}

function picturesOf(clip: StyledClip): { player: boolean; rows: boolean } {
  const pack = packSourceOf(clip.styleId);
  if (pack === undefined) return { player: false, rows: false };
  const reads = shownPictureReads(pack.manifest, clip.options);
  return {
    player: reads.player && clip.player?.avatar === undefined,
    rows: reads.rows && clip.kind === 'element' && clip.type === 'leaderboard',
  };
}

/** The values of the website's profile `clip` draws: those it has none of its own for. */
function profileFields(styles: StyleRegistry, clip: StyledClip): PlayerField[] {
  const pictures = picturesOf(clip);
  return playerFieldsOf(styles, ownerOf(clip)).filter((field) => {
    if (OF_THE_PLAY.has(field)) return false;
    if (field === 'avatar') return pictures.player || pictures.rows;
    return ADDED_TO.has(field) || clip.player?.[field] === undefined;
  });
}

function drawsBeatmap(styles: StyleRegistry, clip: StyledClip, page: string): boolean {
  if (page === '' && writesToken(styles, ownerOf(clip), 'beatmap_url')) return true;
  return (
    clip.kind === 'scene' &&
    beatmapFieldsOf(styles, ownerOf(clip)).some((field) => clip.beatmap?.[field] === undefined)
  );
}

/** The names a card's style reads of each of the player's best scores; none for another clip. */
function topPlayNames(styles: StyleRegistry, clip: StyledClip): readonly string[] {
  if (clip.kind !== 'scene' || clip.scene !== 'results') return [];
  return resolveStyle(styles, 'results', clip.styleId).style?.reads?.items['online.topPlays'] ?? [];
}

function drawsTopPlays(styles: StyleRegistry, clip: StyledClip): boolean {
  return topPlayNames(styles, clip).length > 0 || profileFields(styles, clip).includes('ppGain');
}

function lacksAvatar(
  clip: StyledClip,
  { player, boards }: Readonly<ExportOnline>,
  lost: ReadonlySet<string>,
): boolean {
  const reads = picturesOf(clip);
  const users: OsuUserSummary[] = [
    ...((reads.player || reads.rows) && player !== null ? [player] : []),
    ...(reads.rows ? boards.flatMap(({ scores }) => scores ?? []).map(({ user }) => user) : []),
  ];
  return users.some(({ avatarUrl }) => avatarUrl !== null && lost.has(avatarUrl));
}

function lacksCardPicture(
  styles: StyleRegistry,
  clip: StyledClip,
  { player, topPlays }: Readonly<ExportOnline>,
  lost: ReadonlySet<string>,
): boolean {
  if (clip.kind !== 'scene') return false;
  const fields = profileFields(styles, clip);
  const urls: (string | null | undefined)[] = [];
  if (fields.includes('cover')) urls.push(player?.coverUrl);
  if (fields.includes('badges')) {
    const removed = clip.player?.badges?.removed ?? [];
    const badges = player?.badgeList.map((badge) => badge.imageUrl) ?? [];
    urls.push(...badges.filter((url) => !removed.includes(url)));
  }
  if (topPlayNames(styles, clip).includes('item.cover')) {
    for (const score of topPlays ?? []) {
      const own = clip.topPlays?.edits[rowIdOfScore(score)];
      if (own?.cover === undefined && own?.shown !== false) urls.push(score.beatmap?.coverUrl);
    }
  }
  return urls.some((url) => url != null && lost.has(url));
}

/** What `boards` lack: the ones without any scores, and the ones that list fewer than they should. */
export function boardLacks(
  boards: readonly Readonly<Pick<ExportBoard, 'scores' | 'incomplete'>>[],
): string[] {
  const lacking = boards.filter((board) => board.incomplete);
  return [
    ...(lacking.some(({ scores }) => scores === null) ? [MISSING_BOARD] : []),
    ...(lacking.some(({ scores }) => scores !== null) ? [INCOMPLETE_LEADERBOARD_MESSAGE] : []),
  ];
}

/**
 * What the video of `job` draws of the website and the job has not got, one sentence for each kind.
 * What the website said there is none of is no lack, nor is what a clip has a value of its own for.
 */
export function jobLacks(
  { timeline, online, page }: LackingJob,
  reads: JobReads,
  styles: StyleRegistry = currentStyles(),
): string[] {
  const clips = drawnClips(timeline);
  const lost = reads.lostPictures;
  const told: [boolean, string][] = [
    [
      isLost(reads.player) && clips.some((clip) => profileFields(styles, clip).length > 0),
      MISSING_PLAYER,
    ],
    [
      isLost(reads.topPlays) && clips.some((clip) => drawsTopPlays(styles, clip)),
      MISSING_TOP_PLAYS,
    ],
    [
      isLost(reads.beatmap) && clips.some((clip) => drawsBeatmap(styles, clip, page)),
      MISSING_BEATMAP,
    ],
    [clips.some((clip) => lacksAvatar(clip, online, lost)), MISSING_AVATARS],
    [clips.some((clip) => lacksCardPicture(styles, clip, online, lost)), MISSING_CARD_PICTURES],
  ];
  return [
    ...boardLacks(online.boards),
    ...told.filter(([lacks]) => lacks).map(([, message]) => message),
  ];
}
