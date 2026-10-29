/**
 * Loads what an export draws (`loadExport`): the job's play and its program's time line, what
 * the information widgets show, and the scene data and the player's avatar when the program
 * shows scenes or a failure effect.
 */

import { exportJobView, frameCount } from '@ord/core';
import type {
  ExportJob,
  ExportJobView,
  ProgramTimeline,
  SceneData,
  WidgetSources,
} from '@ord/core';
import { call } from '../ipc.ts';
import { loadWidgetSources } from '../playback/widget-sources.ts';
import { DEFAULT_INFO_WIDGETS } from '../render/hud/info-widgets.ts';
import { buildSceneData } from '../scenes/build-scene-data.ts';
import { loadExportPlay } from './export-play.ts';
import type { ExportPlay } from './export-play.ts';
import { playSceneInput } from './scene-play.ts';

/** Everything loaded for one export (the beatmap, skin, replay frames, pp, scene data). */
export interface LoadedExport {
  /**
   * The job as the renderer reads it: its version 1 view (`exportJobView`), until the renderer
   * draws layouts and time lines itself.
   */
  readonly job: ExportJobView;
  readonly timeline: ProgramTimeline;
  /** Frames of the video (`frameCount(timeline.durationMs, fps)`). */
  readonly frameCount: number;
  /** The play and its program. */
  readonly play: ExportPlay;
  /** What the information widgets show. */
  readonly widgets: WidgetSources;
  /** What the scenes and the failure effect show; null when the program has neither. */
  readonly scenes: SceneData | null;
  /**
   * The player's avatar (a blob URL), for the scenes; null without one. Whoever loaded the
   * export revokes it when the export ends, however it ends.
   */
  readonly avatarUrl: string | null;
}

/** The widgets whose values come from the pp calculator (`pp.difficulty`, `pp.play`). */
const PP_WIDGETS = ['pp', 'stars', 'strainGraph', 'leaderboard'] as const;

/**
 * Whether the export shows anything the pp calculator gives: a widget of {@link PP_WIDGETS}
 * that shows, or a scene (the cards show the stars and the pp). Without it the export does not
 * ask for pp at all.
 */
export function exportNeedsPerformance(job: ExportJobView, timeline: ProgramTimeline): boolean {
  const shown = (id: (typeof PP_WIDGETS)[number]) =>
    job.look.elements[id]?.visible ?? DEFAULT_INFO_WIDGETS[id].visible;
  return PP_WIDGETS.some(shown) || timeline.clips.some((clip) => clip.kind === 'scene');
}

/** Whether the program shows scenes or a failure effect (which need the scene data). */
function needsScenes(timeline: ProgramTimeline): boolean {
  return timeline.clips.some((clip) => clip.kind === 'scene' || clip.kind === 'failEffect');
}

/** The player's avatar as a blob URL, when the API is connected and knows the player. */
async function loadAvatar(widgets: WidgetSources): Promise<string | null> {
  const user = widgets.player;
  if (!user?.hasAvatar) return null;
  try {
    const image = await call('osuApi.avatar', { userId: user.userId });
    if (image === null) return null;
    return URL.createObjectURL(new Blob([image.data], { type: image.mime }));
  } catch {
    return null;
  }
}

/** Loads the job's replay or Auto, beatmap, skin, pp and scene data, and builds its time line. */
export async function loadExport(queued: ExportJob): Promise<LoadedExport> {
  const job = exportJobView(queued);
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
    failTime: play.extent.failTime,
    online,
    performance: exportNeedsPerformance(job, timeline),
  });
  let scenes: SceneData | null = null;
  let avatarUrl: string | null = null;
  if (needsScenes(timeline)) {
    const userId = widgets.player?.userId;
    const [onlineBeatmap, topPlays, avatar] = await Promise.all([
      online
        ? call('osuApi.beatmap', { md5: job.source.beatmap.md5 }).catch(() => null)
        : Promise.resolve(null),
      online && userId !== undefined
        ? call('osuApi.userBest', { userId, limit: 100 }).catch(() => null)
        : Promise.resolve(null),
      loadAvatar(widgets),
    ]);
    avatarUrl = avatar;
    try {
      scenes = await buildSceneData({ widgets, ...playSceneInput(play), onlineBeatmap, topPlays });
    } catch (error) {
      if (avatarUrl !== null) URL.revokeObjectURL(avatarUrl);
      throw error;
    }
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
