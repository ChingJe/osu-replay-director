/**
 * Loads what an export draws (`loadExport`): the job's pictures (the files of its elements and
 * the players' profile pictures it lists), the job's play and its program's time line, what the
 * information widgets show, and the scene data and the player's avatar when the program shows
 * scenes or a failure effect. What the osu! website told of the play is the job's
 * (`ExportJob.online`): the export asks the website nothing (but for a job of an earlier
 * version, which kept nothing).
 */

import { BUILTIN_STYLES, frameCount } from '@ord/core';
import type {
  AvatarRef,
  ExportJob,
  ExportOnline,
  ProgramTimeline,
  SceneData,
  VideoLayout,
  WidgetSources,
} from '@ord/core';
import { call } from '../ipc.ts';
import { skinName } from '../library/skin-name.ts';
import { MissingPicture, windowAssetMedia } from '../render/media/asset-media.ts';
import { askThrough, loadPlayOnline } from '../playback/online-play.ts';
import { leaderboardOrder, loadWidgetSources } from '../playback/widget-sources.ts';
import { avatarOf, avatarPictureUrl } from '../render/media/avatars.ts';
import { buildSceneData } from '../scenes/build-scene-data.ts';
import { ExportFailure } from './export-failure.ts';
import { loadExportPlay } from './export-play.ts';
import type { ExportPlay } from './export-play.ts';
import { playSceneInput } from './scene-play.ts';

/** Everything loaded for one export (the beatmap, skin, replay frames, pp, scene data). */
export interface LoadedExport {
  readonly job: ExportJob;
  readonly timeline: ProgramTimeline;
  /** Frames of the video (`frameCount(timeline.durationMs, fps)`). */
  readonly frameCount: number;
  /** The play and its program. */
  readonly play: ExportPlay;
  /** What the information widgets show. */
  readonly widgets: WidgetSources;
  /** What the scenes and the failure effect show; null when the program has neither. */
  readonly scenes: SceneData | null;
  /** Where the player's avatar is (`ord://avatar/…`), for the scenes; null without one. */
  readonly avatarUrl: string | null;
  /** What the video draws otherwise than the job says (a lost picture), for the user. */
  readonly warnings: readonly string[];
  /**
   * Lets go of the pictures of the job's elements and its profile pictures (loaded into the
   * window's asset media, where the HUD draws them from); whoever loaded the export calls it
   * when the export ends.
   */
  readonly releasePictures: () => void;
}

/**
 * Whether the export shows anything the pp calculator gives: an element of the gameplay that
 * shows in a style that needs it (core's `StyleDefinition.needs`: the pp, the stars, the strain
 * graph, the leaderboard), or a scene (the cards show the stars and the pp). Without it the
 * export does not ask for pp at all.
 */
export function exportNeedsPerformance(layout: VideoLayout, timeline: ProgramTimeline): boolean {
  const needs = layout.elements.some(
    (element) =>
      element.visible &&
      element.scenes.includes('gameplay') &&
      BUILTIN_STYLES.get(element.styleId)?.needs.includes('performance') === true,
  );
  return needs || timeline.clips.some((clip) => clip.kind === 'scene');
}

/** Whether the program shows scenes or a failure effect (which need the scene data). */
function needsScenes(timeline: ProgramTimeline): boolean {
  return timeline.clips.some((clip) => clip.kind === 'scene' || clip.kind === 'failEffect');
}

/** The pictures loaded for an export, and what lets go of them. */
interface LoadedPictures {
  release: () => void;
  /** The job's profile pictures that are kept (a lost one's player gets their initial). */
  avatars: AvatarRef[];
  /** Why the video draws less than the job names (a lost picture), for the user. */
  warnings: string[];
}

/**
 * Loads the pictures of the job's elements and its profile pictures, so that every frame draws
 * them; fails with what the user can do when a file of an element is not in the library any
 * more. A profile picture no longer kept (the API cache was cleared) is drawn as the preview
 * draws a player without one, with their initial, and said in a warning.
 */
async function loadPictures(job: ExportJob): Promise<LoadedPictures> {
  const media = windowAssetMedia();
  let releaseAssets: () => void;
  try {
    releaseAssets = await media.load(job.look.assets);
  } catch (error) {
    if (error instanceof MissingPicture) throw new ExportFailure(error.message);
    throw error;
  }
  let avatars: Awaited<ReturnType<typeof media.loadAvatars>>;
  try {
    avatars = await media.loadAvatars(job.online?.avatars ?? []);
  } catch (error) {
    releaseAssets();
    throw error;
  }
  const { loaded, lost, release } = avatars;
  const warnings =
    lost.length === 0
      ? []
      : [
          `${lost.length === 1 ? 'A profile picture was' : `${lost.length} profile pictures were`} no longer kept (the osu! API cache was cleared): drawn with the players’ initials.`,
        ];
  return {
    release: () => {
      releaseAssets();
      release();
    },
    avatars: loaded,
    warnings,
  };
}

/**
 * Loads the job's pictures, replay or Auto, beatmap, skin, pp and scene data, and builds its
 * time line.
 */
export async function loadExport(job: ExportJob): Promise<LoadedExport> {
  // First: a picture that is gone fails the job before anything long is done.
  const pictures = await loadPictures(job);
  try {
    const parts = await loadExportParts(job, pictures.avatars);
    return { ...parts, warnings: pictures.warnings, releasePictures: pictures.release };
  } catch (error) {
    pictures.release();
    throw error;
  }
}

/**
 * What the website told of the play: the job's (`job.online`, with the pictures of `avatars`,
 * those still kept), asking nothing; for a job of an earlier version, which kept nothing, asked
 * now as it was then (without pictures).
 */
async function exportOnline(
  job: ExportJob,
  playerName: string,
  timeline: ProgramTimeline,
  avatars: AvatarRef[],
): Promise<ExportOnline> {
  if (job.online !== null) return { ...job.online, avatars };
  const connected = await call('osuApi.status', {}).then(
    (status) => status.state === 'connected',
    () => false,
  );
  return loadPlayOnline(askThrough(window.ord!), {
    md5: job.source.beatmap.md5,
    playerName,
    online: connected,
    topPlays: needsScenes(timeline),
    avatars: false,
  });
}

async function loadExportParts(
  job: ExportJob,
  avatars: AvatarRef[],
): Promise<Omit<LoadedExport, 'releasePictures' | 'warnings'>> {
  const play = await loadExportPlay(job);
  const { timeline, replayInfo, events } = play;
  const { data, rules, replay, startTime } = play.play;
  const playerName = replay === null ? 'Auto' : (replayInfo?.playerName ?? replay.playerName ?? '');
  const online = await exportOnline(job, playerName, timeline, avatars);
  const widgets = await loadWidgetSources({
    bridge: window.ord!,
    beatmapKey: job.source.beatmap,
    parsed: data.parsed,
    beatmap: data.beatmap,
    client: rules.client,
    mods: rules.mods,
    clockRate: play.extent.clockRate,
    introStart: startTime,
    events,
    playerName,
    // The job's own date of an Auto play, so that every export of it writes the same `{date}`,
    // in the zone of the computer the job was made on.
    playedAt:
      replay !== null ? replay.timestamp : job.source.kind === 'auto' ? job.source.playedAt : null,
    utcOffset: job.source.utcOffset,
    skinName: await skinName(job.look.skinId),
    failTime: play.extent.failTime,
    online,
    performance: exportNeedsPerformance(job.look.layout, timeline),
    leaderboardOrder: leaderboardOrder(job.look.layout),
  });
  let scenes: SceneData | null = null;
  let avatarUrl: string | null = null;
  if (needsScenes(timeline)) {
    const avatar = avatarOf(widgets, online.player?.userId);
    avatarUrl = avatar === null ? null : avatarPictureUrl(avatar);
    scenes = await buildSceneData({
      widgets,
      ...playSceneInput(play),
      onlineBeatmap: online.beatmap,
      topPlays: online.topPlays,
    });
  }
  return {
    job,
    timeline,
    frameCount: frameCount(timeline.durationMs, job.video.fps),
    play,
    widgets,
    scenes,
    avatarUrl,
  };
}
