/**
 * Complete, valid export jobs for tests: Auto on a made-up difficulty with every setting at its
 * default, or a replay job, in version 1 of the format (as job files and queues of earlier
 * versions hold them) or migrated to the current one. Tests change one field at a time to check what is accepted.
 */
import {
  DEFAULT_AUDIO_MIX,
  DEFAULT_FILE_NAME_TEMPLATE,
  DEFAULT_PROGRAM_SETTINGS,
  DEFAULT_SCENE_STYLE,
  DEFAULT_TRANSITION,
  DEFAULT_VIDEO_SETTINGS,
  EXPORT_JOB_V1_VERSION,
  NATURAL_TUNING_DEFAULTS,
  migrateExportJob,
} from '../packages/core/src/index.ts';
import type { ExportJob, ExportJobV1, Segment } from '../packages/core/src/index.ts';

/** A deep copy of plain data, so that tests can change a job freely. */
function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export const SAMPLE_BEATMAP = { setId: 'imported:Sample Set', md5: '0123456789abcdef'.repeat(2) };

/** Auto with the natural cursor on {@link SAMPLE_BEATMAP}, default settings, no segments. */
export function sampleExportJobV1(): ExportJobV1 {
  return copy<ExportJobV1>({
    version: EXPORT_JOB_V1_VERSION,
    source: {
      kind: 'auto',
      beatmap: SAMPLE_BEATMAP,
      mods: [{ acronym: 'DT', settings: { speed_change: 1.2 } }],
      cursor: { style: 'natural', keys: 'hybrid', seed: 1, tuning: NATURAL_TUNING_DEFAULTS },
    },
    look: {
      skinId: 'builtin:clean',
      backgroundDim: 0.7,
      cursorSize: 1,
      automaticCursorSize: false,
      hideHit300: true,
      skipIntro: true,
      ignoreBeatmapHitsounds: false,
      ignoreBeatmapColours: false,
      elements: {
        keys: { visible: true },
        // The pp's own size: only its place differs from the default layout.
        pp: { visible: true, rect: { x: 24, y: 24, width: 190, height: 40 } },
      },
      scenes: { ...DEFAULT_SCENE_STYLE },
    },
    program: DEFAULT_PROGRAM_SETTINGS,
    video: DEFAULT_VIDEO_SETTINGS,
    audio: { music: 80, effects: 80, ...DEFAULT_AUDIO_MIX },
    output: { folder: null, fileNameTemplate: DEFAULT_FILE_NAME_TEMPLATE },
  });
}

/** A replay job with two segments joined by a crossfade, encoded with ffmpeg. */
export function sampleReplayJobV1(): ExportJobV1 {
  const job = sampleExportJobV1();
  job.source = { kind: 'replay', replayId: 'stable:abc123', beatmap: SAMPLE_BEATMAP };
  const segments: Segment[] = [
    { start: 1000, end: 20_000, transition: { ...DEFAULT_TRANSITION, kind: 'crossfade' } },
    { start: 60_000, end: 90_000, transition: { ...DEFAULT_TRANSITION } },
  ];
  job.program = { ...job.program, segments };
  job.video = {
    ...job.video,
    encoder: { kind: 'ffmpeg', encoder: 'h264_nvenc', audioBitrate: 256_000 },
  };
  return job;
}

/** {@link sampleExportJobV1} in the current format. */
export function sampleExportJob(): ExportJob {
  return migrateExportJob(sampleExportJobV1());
}

/** {@link sampleReplayJobV1} in the current format. */
export function sampleReplayJob(): ExportJob {
  return migrateExportJob(sampleReplayJobV1());
}
