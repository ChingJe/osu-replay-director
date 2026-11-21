/**
 * The export job of what the player shows: the playback's source (the replay, or Auto with its
 * mods and cursor), the player's look (skin, background dim, cursor size, hidden 300s, whether
 * the beatmap's hit sounds and colours are ignored), the studio's project (its layout as shown,
 * its theme, its scenes' styles and options, and its edit time line), the files of its pictures, what the osu! website told the preview of the
 * play (with the players' pictures the video draws), and the export defaults (`Prefs.export`) as the export dialog left them. The dialog shows the result's
 * file name (`formatFileName`) and length (`timelineEnd`) before it is queued.
 */

import { EXPORT_JOB_VERSION, SCENE_KINDS, resolveLayout, resolveSceneLooks } from '@ord/core';
import { ALWAYS_SEEN, reconcileElementClips } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { AssetInfo, ExportJob, ExportLoudness, ExportOnline, ExportSource } from '@ord/core';
import { layoutAssets } from '../assets/asset-catalogue.ts';
import { projectTheme, shownLayout } from '../playback/video-look.ts';
import type { ProjectVideo } from '../playback/video-look.ts';
import { gameplayLook } from '../prefs/gameplay-look.ts';
import type { Prefs } from '../prefs/prefs.ts';
import { NO_ONLINE } from '../playback/online-play.ts';
import { currentStyles, installedPacks } from '../render/pack/installed-packs.ts';
import { drawnAvatars } from './job-online.ts';

export interface ExportJobInput {
  source: ExportSource;
  prefs: Prefs;
  /** The studio's project of the play. */
  project: ProjectVideo & {
    readonly timeline: EditTimeline;
    /** What the preview measured of the loudness of the whole video's mix; the job carries it. */
    readonly loudness?: ExportLoudness | null;
  };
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

/** The job; it passes `checkExportJob`. */
export function buildExportJob(input: ExportJobInput): ExportJob {
  const { prefs, project } = input;
  const defaults = prefs.export;
  // The job names the styles the application has and the packs installed now; it carries the
  // packs its layout uses, so that the export draws them as the preview does.
  const layout = resolveLayout(
    shownLayout(project.layout, input.hudHidden === true),
    currentStyles(),
  ).layout;
  // The HUD hidden in the player is hidden in the video: its clips are disabled with the elements
  // (no clip is made, so nothing needs to say when an element is seen).
  const timeline =
    input.hudHidden === true
      ? reconcileElementClips(project.timeline, layout, project.layout, ALWAYS_SEEN)
      : project.timeline;
  const scenes = resolveSceneLooks(project.scenes, currentStyles()).scenes;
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
      stylePacks: installedPacks().filter(
        (pack) =>
          layout.elements.some((element) => element.styleId === pack.manifest.id) ||
          SCENE_KINDS.some((kind) => scenes[kind].styleId === pack.manifest.id),
      ),
      theme: projectTheme(project, prefs),
      scenes,
      assets: layoutAssets({ layout, scenes }, input.assets ?? new Map(), timeline),
    },
    timeline,
    video: defaults.video,
    output: { ...defaults.output, range: null },
    online: { ...online, avatars: drawnAvatars(online, layout, timeline) },
    ...(project.loudness == null ? {} : { loudness: project.loudness }),
  });
}
