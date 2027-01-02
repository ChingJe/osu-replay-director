/**
 * The export job of a project: the playback's source (the replay, or Auto with its mods and
 * cursor, and the project's intro skip), the studio's project (its edit time line, whose clips
 * carry their styles, options and themes, and whose playfield and game sound clips their skins and
 * gameplay looks), the files of its pictures, what the osu! website told the preview of the
 * play (with the players' pictures the video draws), and the export defaults (`Prefs.export`) as the export dialog left them. The dialog shows the result's
 * file name (`formatFileName`) and length (`timelineEnd`) before it is queued.
 */

import {
  WEBSITE_SCORES,
  EXPORT_JOB_VERSION,
  NEWEST_EXPORT_JOB_VERSION,
  needsLocalRows,
  placeCardIds,
  shapedVideo,
  jobBoardQueries,
  withScoresFrom,
} from '@ord/core';
import { clipsOfPlay, playsOf, resolveClipLooks, shapeOf, styledClipsOf } from '@ord/core/edit';
import type { EditTimeline, OtherPlay } from '@ord/core/edit';
import type {
  AssetInfo,
  CardPlaceJudge,
  ExportJob,
  ExportLocal,
  ExportLoudness,
  ExportOnline,
  ExportSource,
  OtherJobPlay,
  UnsetScoresFrom,
} from '@ord/core';
import { layoutAssets } from '../assets/asset-catalogue.ts';
import type { ProjectVideo } from '../playback/video-look.ts';
import type { Prefs } from '../prefs/prefs.ts';
import { NO_ONLINE } from '../playback/online-play.ts';
import { currentStyles, installedPacks } from '../render/pack/installed-packs.ts';
import { drawnAvatars } from './job-online.ts';

/** What is played, before the project's intro skip is added (`ExportSource.skipIntro`). */
export type ExportJobSource = ExportSource extends infer S
  ? S extends unknown
    ? Omit<S, 'skipIntro'>
    : never
  : never;

/** What a job keeps of a play: what it is, and what the preview was told of it. */
export interface PlayOfJob {
  source: ExportJobSource;
  /**
   * What the osu! website told the preview of the play (`jobOnline`), with every picture the
   * preview has: the job keeps those its video draws. Nothing of the website when absent.
   */
  online?: Readonly<ExportOnline>;
  /**
   * The library's replays the leaderboards of the time line list (`BoardPool.exportedLocal`);
   * null when none does.
   */
  local?: Readonly<ExportLocal> | null;
  /** What stands in for the source of a leaderboard nobody chose one for; absent: the website. */
  unsetScoresFrom?: UnsetScoresFrom;
}

export type OtherPlayOfJob = PlayOfJob & { readonly play: OtherPlay };

export interface ExportJobInput extends PlayOfJob {
  /** The plays the project's time line names besides the first. */
  others?: readonly OtherPlayOfJob[];
  prefs: Prefs;
  /** The studio's project of the play: its look, its intro skip and its time line (whose playfield and game sound clips carry their skins). */
  project: ProjectVideo & {
    readonly skipIntro: boolean;
    readonly timeline: EditTimeline;
    /** What the preview measured of the loudness of the whole video's mix; the job carries it. */
    readonly loudness?: ExportLoudness | null;
    readonly songOffsetMs?: number | undefined;
  };
  /** The files of the library by hash (`assets.list`), which name the clips' pictures. */
  assets?: ReadonlyMap<string, AssetInfo>;
  /**
   * Whether a card draws the play's place, when that is known: the boards and the library's
   * replays the job keeps are those of the cards that do (`online` and `local` were loaded for
   * them). Every card counts as drawing it when absent.
   */
  drawsPlace?: CardPlaceJudge | undefined;
}

/** The website's data and the library's replays that `timeline` draws of a play. */
function dataOf(
  { online = NO_ONLINE, local }: Readonly<PlayOfJob>,
  timeline: Readonly<EditTimeline>,
  drawsPlace?: CardPlaceJudge,
): Pick<ExportJob, 'online' | 'local'> {
  // Kept exactly when a clip lists the replays (the check of a job requires it); a preview that
  // read none (it had no library to ask) leaves the clips a list of no replays.
  const lists = needsLocalRows(
    jobBoardQueries(timeline, shapeOf(timeline), currentStyles(), drawsPlace),
  );
  return {
    online: { ...(online as ExportOnline), avatars: drawnAvatars(online, timeline) },
    ...(lists ? { local: (local as ExportLocal | null | undefined) ?? { rows: [] } } : {}),
  };
}

/** What the job keeps of the plays `timeline` names besides the first. */
function othersOf(
  { others = [], project: { skipIntro } }: ExportJobInput,
  timeline: Readonly<EditTimeline>,
): OtherJobPlay[] {
  return playsOf(timeline).flatMap((play) => {
    if (play === 1) return [];
    const other = others.find((each) => each.play === play);
    if (other?.source.kind !== 'replay') throw new RangeError(`There is no replay of play ${play}`);
    const source = { ...other.source, skipIntro };
    return [{ play, source, ...dataOf(other, clipsOfPlay(timeline, play)) }];
  });
}

/** The job; it passes `checkExportJob`. */
export function buildExportJob(input: ExportJobInput): ExportJob {
  const { prefs, project } = input;
  const defaults = prefs.export;
  // The job names the styles the application has and the packs installed now; it carries the
  // packs its clips use, so that the export draws them as the preview does.
  let sourced = withScoresFrom(project.timeline, input.unsetScoresFrom ?? WEBSITE_SCORES, 1);
  for (const { play, unsetScoresFrom } of input.others ?? []) {
    sourced = withScoresFrom(sourced, unsetScoresFrom ?? WEBSITE_SCORES, play);
  }
  const { timeline } = resolveClipLooks(sourced, currentStyles());
  const styled = styledClipsOf(timeline);
  const others = othersOf(input, timeline);
  const { songOffsetMs } = project;
  const readBy04 = others.length === 0 && songOffsetMs === undefined;
  // A copy: the job travels and is kept, and must not share objects with the prefs or the
  // project.
  return structuredClone({
    version: readBy04 ? EXPORT_JOB_VERSION : NEWEST_EXPORT_JOB_VERSION,
    source: { ...input.source, skipIntro: project.skipIntro },
    ...(others.length === 0 ? {} : { others }),
    look: {
      stylePacks: installedPacks().filter((pack) =>
        styled.some((clip) => clip.styleId === pack.manifest.id),
      ),
      assets: layoutAssets({ clips: styled }, input.assets ?? new Map(), timeline),
    },
    timeline,
    video: shapedVideo(defaults.video, shapeOf(timeline)),
    output: { ...defaults.output, range: null },
    ...dataOf(input, clipsOfPlay(timeline, 1), input.drawsPlace),
    // Which cards draw the play's place, where the maker could tell: a command-line export reads
    // it, and a job without it (an earlier version's) asks for every card's board.
    ...(input.drawsPlace === undefined
      ? {}
      : { placeCards: placeCardIds(timeline, input.drawsPlace) }),
    ...(project.loudness == null ? {} : { loudness: project.loudness }),
    ...(songOffsetMs === undefined ? {} : { songOffsetMs }),
  });
}
