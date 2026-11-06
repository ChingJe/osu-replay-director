/**
 * The export job of what the player shows: the playback's source (the replay, or Auto with its
 * mods and cursor), the player's look (skin, background dim, cursor size, hidden 300s, whether
 * the beatmap's hit sounds and colours are ignored), the studio's project (its layout as shown,
 * its theme, its scenes' styles and options, and its edit time line), the files of its pictures, what the osu! website told the preview of the
 * play (with the players' pictures the video draws), the music and effects volumes, and the
 * export defaults (`Prefs.export`) as the export dialog left them. The dialog shows the result's
 * file name (`formatFileName`) and length (`timelineEnd`) before it is queued.
 */

import { BUILTIN_STYLES, EXPORT_JOB_VERSION, resolveSceneLooks } from '@ord/core';
import { ALWAYS_SEEN, reconcileElementClips } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { AssetInfo, ExportJob, ExportOnline, ExportSource, GameplayLook } from '@ord/core';
import { layoutAssets } from '../assets/asset-catalogue.ts';
import { projectScenes, projectTheme, shownLayout } from '../playback/video-look.ts';
import type { ProjectVideo } from '../playback/video-look.ts';
import type { Prefs } from '../prefs.ts';
import { NO_ONLINE } from '../playback/online-play.ts';
import { drawnAvatars } from './job-online.ts';

export interface ExportJobInput {
  source: ExportSource;
  prefs: Prefs;
  /** The studio's project of the play. */
  project: ProjectVideo & { readonly timeline: EditTimeline };
  /** Whether the player hides the HUD (H): the video then shows the playfield only. */
  hudHidden?: boolean;
  /** The files of the library by hash (`assets.list`), which name the layout's pictures. */
  assets?: ReadonlyMap<string, AssetInfo>;
  /**
   * What the osu! website told the preview of the play (`jobOnline`), with every picture the
   * preview has: the job keeps those its video draws. Nothing of the website when absent.
   */
  online?: Readonly<ExportOnline>;
}

/** How the gameplay of a video looks by the player's settings. */
export function gameplayLook(prefs: Pick<Prefs, 'playback' | 'showHit300'>): GameplayLook {
  return {
    backgroundDim: prefs.playback.backgroundDim / 100,
    cursorSize: prefs.playback.cursorSize,
    automaticCursorSize: prefs.playback.automaticCursorSize,
    hideHit300: !prefs.showHit300,
    skipIntro: prefs.playback.skipIntro,
    ignoreBeatmapHitsounds: prefs.playback.ignoreBeatmapHitsounds,
    ignoreBeatmapColours: prefs.playback.ignoreBeatmapColours,
    ignoreBeatmapSkin: prefs.playback.ignoreBeatmapSkin,
  };
}

/** The job; it passes `checkExportJob`. */
export function buildExportJob(input: ExportJobInput): ExportJob {
  const { prefs, project } = input;
  const defaults = prefs.export;
  const layout = shownLayout(project.layout, input.hudHidden === true);
  // The HUD hidden in the player is hidden in the video: its clips are disabled with the elements
  // (no clip is made, so nothing needs to say when an element is seen).
  const timeline =
    input.hudHidden === true
      ? reconcileElementClips(project.timeline, layout, project.layout, ALWAYS_SEEN)
      : project.timeline;
  const online = input.online ?? NO_ONLINE;
  // A copy: the job travels and is kept, and must not share objects with the prefs or the
  // project.
  return structuredClone({
    version: EXPORT_JOB_VERSION,
    source: input.source,
    look: {
      skinId: prefs.skinId,
      gameplay: gameplayLook(prefs),
      layout,
      theme: projectTheme(project, prefs),
      scenes: resolveSceneLooks(projectScenes(project), BUILTIN_STYLES).scenes,
      assets: layoutAssets(layout, input.assets ?? new Map(), timeline),
    },
    timeline,
    video: defaults.video,
    audio: { music: prefs.volume.music, effects: prefs.volume.effects, ...defaults.audio },
    output: { ...defaults.output, range: null },
    online: { ...online, avatars: drawnAvatars(online, layout, timeline) },
  });
}
