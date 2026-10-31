/**
 * The export job of the edit time line: what replaces `ExportJob` (`job.ts`) when the export
 * switches to the edit time line, at version 1. It is the current job with an `EditTimeline` and
 * an optional range of the video to export; nothing builds or reads it yet.
 *
 * `look.assets` widens to every file the job reads: those of the layout's drawn elements and those
 * of the time line's sound clips, each with its name (shown on the placeholder of a missing file).
 * A missing file is not an error of the job: the export draws a placeholder and the sound is
 * silent.
 */

import type { EditTimeline } from '../edit/edit-timeline.ts';
import type {
  AudioSettings,
  ExportLook,
  ExportSource,
  OutputSettings,
  VideoSettings,
} from './job.ts';
import type { ExportOnline } from './online.ts';

/** The version of the edit time line's job format. */
export const EDIT_EXPORT_JOB_VERSION = 1;

export interface EditExportJob {
  version: typeof EDIT_EXPORT_JOB_VERSION;
  source: ExportSource;
  look: ExportLook;
  timeline: EditTimeline;
  video: VideoSettings;
  audio: AudioSettings;
  /**
   * Where and under which name, and `range`: only video ms `[start, end)` (from the in point to
   * the out point, on frame boundaries); null for the whole video.
   */
  output: OutputSettings & { range: { start: number; end: number } | null };
  online: ExportOnline;
}
