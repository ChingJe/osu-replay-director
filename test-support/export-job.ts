/**
 * Complete, valid export jobs for tests: Auto on a made-up difficulty with every setting at its
 * default, or a replay job. Tests change one field at a time to check what is accepted.
 */
import {
  DEFAULT_AUDIO_MIX,
  DEFAULT_FILE_NAME_TEMPLATE,
  DEFAULT_PROGRAM_SETTINGS,
  DEFAULT_SCENE_STYLE,
  DEFAULT_TRANSITION,
  DEFAULT_VIDEO_SETTINGS,
  EXPORT_JOB_VERSION,
  NATURAL_TUNING_DEFAULTS,
  builtinSceneLooks,
  classicThemeWithAccent,
  defaultLayout,
  timelineFromProgram,
} from '../packages/core/src/index.ts';
import { buildEditTimeline } from '../packages/core/src/edit/build-timeline.ts';
import { DEFAULT_TIMELINE_RULES } from '../packages/core/src/edit/rules.ts';
import type { PlayFacts } from '../packages/core/src/edit/play-facts.ts';
import { EDIT_EXPORT_JOB_VERSION } from '../packages/core/src/export/edit-job.ts';
import type { EditExportJob } from '../packages/core/src/export/edit-job.ts';
import type { ExportJob, Segment, VideoLayout } from '../packages/core/src/index.ts';
import { EMPTY_ONLINE } from './scene-data.ts';

/** A deep copy of plain data, so that tests can change a job freely. */
function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export const SAMPLE_BEATMAP = { setId: 'imported:Sample Set', md5: '0123456789abcdef'.repeat(2) };

/** The date the sample Auto play is given, ms since 1970. */
export const SAMPLE_PLAYED_AT = Date.UTC(2026, 0, 1);

/** The default layout with the keys shown and the pp moved (at its own size) to the corner. */
function sampleLayout(): VideoLayout {
  const layout = defaultLayout();
  for (const element of layout.elements) {
    if (element.id === 'keys') element.visible = true;
    if (element.id === 'pp') {
      element.visible = true;
      element.rect = { x: 24, y: 24, width: 190, height: 40 };
    }
  }
  return layout;
}

/** Auto with the natural cursor on {@link SAMPLE_BEATMAP}, default settings, no segments. */
export function sampleExportJob(): ExportJob {
  return copy<ExportJob>({
    version: EXPORT_JOB_VERSION,
    source: {
      kind: 'auto',
      beatmap: SAMPLE_BEATMAP,
      mods: [{ acronym: 'DT', settings: { speed_change: 1.2 } }],
      cursor: { style: 'natural', keys: 'hybrid', seed: 1, tuning: NATURAL_TUNING_DEFAULTS },
      playedAt: SAMPLE_PLAYED_AT,
      utcOffset: null,
    },
    look: {
      skinId: 'builtin:clean',
      gameplay: {
        backgroundDim: 0.7,
        cursorSize: 1,
        automaticCursorSize: false,
        hideHit300: true,
        skipIntro: true,
        ignoreBeatmapHitsounds: false,
        ignoreBeatmapColours: false,
        ignoreBeatmapSkin: false,
      },
      layout: sampleLayout(),
      theme: classicThemeWithAccent(DEFAULT_SCENE_STYLE.accent),
      scenes: builtinSceneLooks(DEFAULT_SCENE_STYLE, DEFAULT_PROGRAM_SETTINGS.failure.style),
      assets: [],
    },
    timeline: timelineFromProgram(DEFAULT_PROGRAM_SETTINGS),
    video: DEFAULT_VIDEO_SETTINGS,
    audio: { music: 80, effects: 80, ...DEFAULT_AUDIO_MIX },
    output: { folder: null, fileNameTemplate: DEFAULT_FILE_NAME_TEMPLATE },
    online: EMPTY_ONLINE,
  });
}

/** A replay job with two segments joined by a crossfade, encoded with ffmpeg. */
export function sampleReplayJob(): ExportJob {
  const job = sampleExportJob();
  job.source = {
    kind: 'replay',
    replayId: 'stable:abc123',
    beatmap: { ...SAMPLE_BEATMAP },
    utcOffset: null,
  };
  const segments: Segment[] = [
    { start: 1000, end: 20_000, transition: { ...DEFAULT_TRANSITION, kind: 'crossfade' } },
    { start: 60_000, end: 90_000, transition: { ...DEFAULT_TRANSITION } },
  ];
  job.timeline = timelineFromProgram({ ...DEFAULT_PROGRAM_SETTINGS, segments });
  job.video = {
    ...job.video,
    encoder: { kind: 'ffmpeg', encoder: 'h264_nvenc', audioBitrate: 256_000 },
  };
  return job;
}

/** The play facts of the sample jobs: a minute of play at DT's rate, a two-minute song. */
export const SAMPLE_FACTS: PlayFacts = Object.freeze({
  play: Object.freeze({ start: 1000, end: 61_000, failTime: null, clockRate: 1.2 }),
  previewTime: 30_000,
  songLength: 120_000,
}) as PlayFacts;

/** {@link sampleExportJob} for the edit time line: the default time line of {@link SAMPLE_FACTS}. */
export function sampleEditExportJob(): EditExportJob {
  const job = sampleExportJob();
  const timeline = buildEditTimeline({
    rules: DEFAULT_TIMELINE_RULES,
    layout: job.look.layout,
    tracks: null,
    facts: SAMPLE_FACTS,
  });
  return copy<EditExportJob>({
    version: EDIT_EXPORT_JOB_VERSION,
    source: job.source,
    look: job.look,
    timeline,
    video: job.video,
    audio: job.audio,
    output: { ...job.output, range: null },
    online: job.online,
  });
}
