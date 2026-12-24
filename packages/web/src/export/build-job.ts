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
  needsLocalRows,
  placeCardIds,
  shapedVideo,
  jobBoardQueries,
  withScoresFrom,
} from '@ord/core';
import { resolveClipLooks, shapeOf, styledClipsOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type {
  AssetInfo,
  CardPlaceJudge,
  ExportJob,
  ExportLocal,
  ExportLoudness,
  ExportOnline,
  ExportSource,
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

export interface ExportJobInput {
  source: ExportJobSource;
  prefs: Prefs;
  /** The studio's project of the play: its look, its intro skip and its time line (whose playfield and game sound clips carry their skins). */
  project: ProjectVideo & {
    readonly skipIntro: boolean;
    readonly timeline: EditTimeline;
    /** What the preview measured of the loudness of the whole video's mix; the job carries it. */
    readonly loudness?: ExportLoudness | null;
  };
  /** The files of the library by hash (`assets.list`), which name the clips' pictures. */
  assets?: ReadonlyMap<string, AssetInfo>;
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
  /**
   * Whether a card draws the play's place, when that is known: the boards and the library's
   * replays the job keeps are those of the cards that do (`online` and `local` were loaded for
   * them). Every card counts as drawing it when absent.
   */
  drawsPlace?: CardPlaceJudge | undefined;
}

/** The job; it passes `checkExportJob`. */
export function buildExportJob(input: ExportJobInput): ExportJob {
  const { prefs, project } = input;
  const defaults = prefs.export;
  // The job names the styles the application has and the packs installed now; it carries the
  // packs its clips use, so that the export draws them as the preview does.
  const sourced = withScoresFrom(project.timeline, input.unsetScoresFrom ?? WEBSITE_SCORES);
  const { timeline } = resolveClipLooks(sourced, currentStyles());
  const styled = styledClipsOf(timeline);
  const online = input.online ?? NO_ONLINE;
  // A copy: the job travels and is kept, and must not share objects with the prefs or the
  // project.
  return structuredClone({
    version: EXPORT_JOB_VERSION,
    source: { ...input.source, skipIntro: project.skipIntro },
    look: {
      stylePacks: installedPacks().filter((pack) =>
        styled.some((clip) => clip.styleId === pack.manifest.id),
      ),
      assets: layoutAssets({ clips: styled }, input.assets ?? new Map(), timeline),
    },
    timeline,
    video: shapedVideo(defaults.video, shapeOf(timeline)),
    output: { ...defaults.output, range: null },
    online: { ...online, avatars: drawnAvatars(online, timeline) },
    // Kept exactly when a clip lists the replays (the check of a job requires it); a preview that
    // read none (it had no library to ask) leaves the clips a list of no replays.
    ...(needsLocalRows(jobBoardQueries(timeline, currentStyles(), input.drawsPlace))
      ? { local: input.local ?? { rows: [] } }
      : {}),
    // Which cards draw the play's place, where the maker could tell: a command-line export reads
    // it, and a job without it (an earlier version's) asks for every card's board.
    ...(input.drawsPlace === undefined
      ? {}
      : { placeCards: placeCardIds(timeline, input.drawsPlace) }),
    ...(project.loudness == null ? {} : { loudness: project.loudness }),
  });
}
