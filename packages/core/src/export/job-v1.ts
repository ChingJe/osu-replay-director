/**
 * Version 1 of the export job format, as jobs were made before layouts: the look is the
 * player's settings, whether each built-in element shows (and its box), and one style for the
 * scenes; the program is the segment editor's `ProgramSettings`. Such jobs (job files, queues
 * saved by an earlier version) are migrated to the current format (`migrateExportJob`); until
 * the renderer draws layouts, it reads a job through its version 1 view (`exportJobView`).
 */

import type { ExportSource, AudioSettings, OutputSettings, VideoSettings } from './job.ts';
import type { ProgramSettings } from './program.ts';

export const EXPORT_JOB_V1_VERSION = 1;

/**
 * Where one HUD element or widget is and whether it shows, in the pixels of a 1920x1080 frame
 * (the frame the layout editor shows; other sizes scale with the frame's height, see the
 * renderer's `widgetX`). The rectangle is optional: absent, the element keeps its default place.
 */
export interface ElementPlacement {
  visible: boolean;
  rect?: { x: number; y: number; width: number; height: number };
}

/** The style every scene of a video shares. */
export interface SceneStyle {
  /** Accent colour of the cards, `#rrggbb` (lower case). */
  accent: string;
  /** How the intro cards are laid out. */
  align: 'center' | 'left';
}

export const DEFAULT_SCENE_STYLE: Readonly<SceneStyle> = Object.freeze({
  accent: '#7cc4ff',
  align: 'center',
});

/** How a version 1 job looks: the player's settings when the job was made. */
export interface ExportLookV1 {
  /** Library id of the skin. */
  skinId: string;
  /** Background dim, 0 (none) to 1 (black). */
  backgroundDim: number;
  /** Cursor size, 1 being the skin's; 0.5–2. */
  cursorSize: number;
  /**
   * osu!'s automatic cursor size: the cursor size is also scaled by the beatmap's circle size
   * (`automaticCursorScale`). Off when absent (jobs made before the option).
   */
  automaticCursorSize?: boolean;
  /** Whether 300 judgements are left out. */
  hideHit300: boolean;
  /**
   * "Skip intro automatically": the gameplay starts where skipping the intro lands (the skip
   * target, when the beatmap has an intro to skip) instead of the player's start; the intro
   * cards still come first. On when absent, as the option is by default.
   */
  skipIntro?: boolean;
  /**
   * osu!'s "ignore beatmap hitsounds": every hit sound is the skin's (the beatmap folder's
   * samples are left out). Off when absent (jobs made before the option).
   */
  ignoreBeatmapHitsounds?: boolean;
  /**
   * osu!'s "ignore beatmap colours": the skin's combo and slider colours instead of the
   * beatmap's `[Colours]`. Off when absent.
   */
  ignoreBeatmapColours?: boolean;
  /**
   * Placement of HUD elements and widgets by their id (the renderer's `HudElementId`s and the
   * widget ids of `INFO_WIDGET_IDS`); an element not listed keeps its default. Ids the renderer
   * does not know are ignored, so a job stays valid when elements are renamed or removed.
   */
  elements: Record<string, ElementPlacement>;
  scenes: SceneStyle;
}

/** The switches of {@link ExportLookV1} that older jobs leave out. */
type LookSwitch =
  'automaticCursorSize' | 'skipIntro' | 'ignoreBeatmapHitsounds' | 'ignoreBeatmapColours';

/** An {@link ExportLookV1} with every switch given. */
export type ResolvedLook = ExportLookV1 & Required<Pick<ExportLookV1, LookSwitch>>;

/**
 * `look` with the switches it leaves out at their values when absent: the automatic cursor
 * size and both "ignore beatmap" options off, skipping the intro on.
 */
export function resolvedLook(look: ExportLookV1): ResolvedLook {
  return {
    ...look,
    automaticCursorSize: look.automaticCursorSize ?? false,
    skipIntro: look.skipIntro ?? true,
    ignoreBeatmapHitsounds: look.ignoreBeatmapHitsounds ?? false,
    ignoreBeatmapColours: look.ignoreBeatmapColours ?? false,
  };
}

export interface ExportJobV1 {
  version: typeof EXPORT_JOB_V1_VERSION;
  source: ExportSource;
  look: ExportLookV1;
  program: ProgramSettings;
  video: VideoSettings;
  audio: AudioSettings;
  output: OutputSettings;
}

/** A version 1 job with every switch of its look given: what the renderer reads. */
export type ExportJobView = ExportJobV1 & { look: ResolvedLook };
