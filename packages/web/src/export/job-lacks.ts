/** What the video of a job is drawn without because the osu! website did not give it, for the user. */

import { rowIdOfScore } from '@ord/core';
import type {
  ExportBoard,
  ExportOnline,
  FrameShape,
  OsuUserSummary,
  StyleRegistry,
} from '@ord/core';
import { shapeOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { OnlineReads } from '../playback/online-play.ts';
import { isLost } from '../playback/play-website.ts';
import { INCOMPLETE_LEADERBOARD_MESSAGE } from '../playback/widget-sources.ts';
import {
  drawnClips,
  drawsBeatmap,
  drawsTopPlays,
  picturesOf,
  profileFields,
  topPlayNames,
} from '../project/website-needs.ts';
import type { StyledClip } from '../project/website-needs.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';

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
  readonly lostPictures: ReadonlySet<string>;
}

export interface LackingJob {
  readonly timeline: Readonly<EditTimeline>;
  readonly online: Readonly<ExportOnline>;
  /** The beatmap's page on the website as the job's texts write it; empty when it is not known. */
  readonly page: string;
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
  shape: FrameShape,
  clip: StyledClip,
  { player, topPlays }: Readonly<ExportOnline>,
  lost: ReadonlySet<string>,
): boolean {
  if (clip.kind !== 'scene') return false;
  const fields = profileFields(styles, clip, shape);
  const urls: (string | null | undefined)[] = [];
  if (fields.includes('cover')) urls.push(player?.coverUrl);
  if (fields.includes('badges')) {
    const removed = clip.player?.badges?.removed ?? [];
    const badges = player?.badgeList.map((badge) => badge.imageUrl) ?? [];
    urls.push(...badges.filter((url) => !removed.includes(url)));
  }
  if (topPlayNames(styles, clip, shape).includes('item.cover')) {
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
  const shape = shapeOf(timeline);
  const lost = reads.lostPictures;
  const told: [boolean, string][] = [
    [
      isLost(reads.player) && clips.some((clip) => profileFields(styles, clip, shape).length > 0),
      MISSING_PLAYER,
    ],
    [
      isLost(reads.topPlays) && clips.some((clip) => drawsTopPlays(styles, clip, shape)),
      MISSING_TOP_PLAYS,
    ],
    [
      isLost(reads.beatmap) && clips.some((clip) => drawsBeatmap(styles, clip, shape, page)),
      MISSING_BEATMAP,
    ],
    [clips.some((clip) => lacksAvatar(clip, online, lost)), MISSING_AVATARS],
    [
      clips.some((clip) => lacksCardPicture(styles, shape, clip, online, lost)),
      MISSING_CARD_PICTURES,
    ],
  ];
  return [
    ...boardLacks(online.boards),
    ...told.filter(([lacks]) => lacks).map(([, message]) => message),
  ];
}
