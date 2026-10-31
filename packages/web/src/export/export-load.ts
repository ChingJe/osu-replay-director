/**
 * Loads what an export draws (`loadExport`): the job's pictures (the files of its elements and
 * the players' profile pictures it lists), the job's play and its program's time line, what the
 * information widgets show, and the scene data and the player's avatar when the program shows
 * scenes or a failure effect.
 */

import { BUILTIN_STYLES, frameCount } from '@ord/core';
import type { ExportJob, ProgramTimeline, SceneData, VideoLayout, WidgetSources } from '@ord/core';
import { call } from '../ipc.ts';
import { skinName } from '../library/skin-name.ts';
import { MissingPicture, windowAssetMedia } from '../render/media/asset-media.ts';
import { leaderboardOrder, loadWidgetSources } from '../playback/widget-sources.ts';
import { buildSceneData } from '../scenes/build-scene-data.ts';
import { loadSceneOnline } from '../scenes/scene-sources.ts';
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

/**
 * Loads the pictures of the job's elements and its profile pictures, so that every frame draws
 * them; fails with what the user can do when one is not in the library (the cache) any more.
 */
async function loadPictures(job: ExportJob): Promise<() => void> {
  const media = windowAssetMedia();
  const releases: (() => void)[] = [];
  const release = () => {
    for (const done of releases) done();
  };
  try {
    releases.push(await media.load(job.look.assets));
    releases.push(await media.loadAvatars(job.look.avatars));
    return release;
  } catch (error) {
    release();
    if (error instanceof MissingPicture) throw new ExportFailure(error.message);
    throw error;
  }
}

/**
 * Loads the job's pictures, replay or Auto, beatmap, skin, pp and scene data, and builds its
 * time line.
 */
export async function loadExport(job: ExportJob): Promise<LoadedExport> {
  // First: a picture that is gone fails the job before anything long is done.
  const releasePictures = await loadPictures(job);
  try {
    return { ...(await loadExportParts(job)), releasePictures };
  } catch (error) {
    releasePictures();
    throw error;
  }
}

async function loadExportParts(job: ExportJob): Promise<Omit<LoadedExport, 'releasePictures'>> {
  const play = await loadExportPlay(job);
  const { timeline, replayInfo, events } = play;
  const { data, rules, replay, startTime } = play.play;
  const online = await call('osuApi.status', {}).then(
    (status) => status.state === 'connected',
    () => false,
  );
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
    playerName: replay === null ? 'Auto' : (replayInfo?.playerName ?? replay.playerName ?? ''),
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
    // What the preview showed, whatever the website has now.
    avatars: job.look.avatars,
  });
  let scenes: SceneData | null = null;
  let avatarUrl: string | null = null;
  if (needsScenes(timeline)) {
    const { onlineBeatmap, topPlays, ...rest } = await loadSceneOnline(
      widgets,
      job.source.beatmap.md5,
      online,
    );
    avatarUrl = rest.avatarUrl;
    scenes = await buildSceneData({ widgets, ...playSceneInput(play), onlineBeatmap, topPlays });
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
