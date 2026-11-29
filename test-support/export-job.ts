/**
 * Complete, valid export jobs for tests: Auto on a made-up difficulty with every setting at its
 * default and the default edit time line of {@link SAMPLE_FACTS}, or a replay job. Tests change one
 * field at a time to check what is accepted.
 */
import {
  BUILTIN_STYLES,
  DEFAULT_FILE_NAME_TEMPLATE,
  DEFAULT_VIDEO_SETTINGS,
  EXPORT_JOB_VERSION,
  NATURAL_TUNING_DEFAULTS,
  CLASSIC_THEME,
  builtinSceneChoices,
  classicThemeWithAccent,
} from '../packages/core/src/index.ts';
import { DEFAULT_PRESET_TRACKS } from '../packages/core/src/layout-presets/builtin-layout-presets.ts';
import { cardClipsOf } from '../packages/core/src/edit/card-look.ts';
import { buildEditTimeline } from '../packages/core/src/edit/build-timeline.ts';
import { elementClipsOf } from '../packages/core/src/edit/element-look.ts';
import type { EditTimeline } from '../packages/core/src/edit/edit-timeline.ts';
import { DEFAULT_TIMELINE_RULES } from '../packages/core/src/edit/rules.ts';
import type { PlayFacts } from '../packages/core/src/edit/play-facts.ts';
import { validateStylePack } from '../packages/core/src/index.ts';
import type { ExportJob, SceneKind, StylePackManifest } from '../packages/core/src/index.ts';
import { scenePackManifest } from './scene-pack.ts';
import type { ScenePackOptions } from './scene-pack.ts';
import { EMPTY_ONLINE } from './scene-data.ts';

/** A deep copy of plain data, so that tests can change a job freely. */
function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export const SAMPLE_BEATMAP = { setId: 'imported:Sample Set', md5: '0123456789abcdef'.repeat(2) };

/** The date the sample Auto play is given, ms since 1970. */
const SAMPLE_PLAYED_AT = Date.UTC(2026, 0, 1);

/** The play facts of the sample jobs: a minute of play at DT's rate, a two-minute song. */
const SAMPLE_FACTS: PlayFacts = Object.freeze({
  play: Object.freeze({ start: 1000, end: 61_000, failTime: null, clockRate: 1.2 }),
  previewTime: 30_000,
  songLength: 120_000,
  appears: {},
}) as PlayFacts;

/** Auto with the natural cursor on {@link SAMPLE_BEATMAP}, default settings, the default time line. */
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
        cursorSize: 1,
        automaticCursorSize: false,
        hideHit300: true,
        skipIntro: true,
        ignoreBeatmapHitsounds: false,
        ignoreBeatmapColours: false,
        ignoreBeatmapSkin: false,
      },
      stylePacks: [],
      theme: classicThemeWithAccent(CLASSIC_THEME.accent),
      assets: [],
    },
    timeline: buildEditTimeline({
      cards: builtinSceneChoices(),
      rules: DEFAULT_TIMELINE_RULES,
      tracks: DEFAULT_PRESET_TRACKS,
      facts: SAMPLE_FACTS,
    }),
    video: DEFAULT_VIDEO_SETTINGS,
    output: { folder: null, fileNameTemplate: DEFAULT_FILE_NAME_TEMPLATE, range: null },
    online: EMPTY_ONLINE,
  });
}

/** A replay job, encoded with ffmpeg. */
export function sampleReplayJob(): ExportJob {
  const job = sampleExportJob();
  job.source = {
    kind: 'replay',
    replayId: 'stable:abc123',
    beatmap: { ...SAMPLE_BEATMAP },
    utcOffset: null,
  };
  job.video = {
    ...job.video,
    encoder: { kind: 'ffmpeg', encoder: 'h264_nvenc', audioBitrate: 256_000 },
  };
  return job;
}

/**
 * `job` with its `kind` cards drawn in the made-up pack of a scene (`scene-pack.ts`, made as
 * `pack` says), which the job carries; the cards' options are the pack's defaults with `options`
 * over them. Changes `job` and returns it.
 */
export function withScenePack(
  job: ExportJob,
  kind: SceneKind,
  options: Record<string, number | string | boolean> = {},
  pack: ScenePackOptions = {},
): ExportJob {
  const manifest = scenePackManifest(kind, pack) as unknown as StylePackManifest;
  const result = validateStylePack(copy(manifest), ['style.json']);
  if (!result.ok) throw new Error('the made-up pack of a scene is not sound');
  job.look.stylePacks = [
    ...job.look.stylePacks,
    { sha256: 'a'.repeat(64), manifest, needs: result.pack.needs },
  ];
  for (const card of cardClipsOf(job.timeline)) {
    if (card.scene !== kind) continue;
    card.styleId = manifest.id;
    card.options = {
      bar: true,
      colour: '#ff5050',
      size: 96,
      ...(pack.picture === true ? { picture: '' } : {}),
      ...options,
    };
  }
  return job;
}

/** The sample job with its `kind` scene drawn in the made-up pack of a scene. */
export function sampleJobWithScenePack(
  kind: SceneKind = 'playerCard',
  options: Record<string, number | string | boolean> = {},
): ExportJob {
  return withScenePack(sampleExportJob(), kind, options);
}

/**
 * The sample job with its leaderboard in the style `styleId` of a set, every option as that style
 * had it when the job was written by v0.1.0: the options it has now but the three that make a
 * list follow the play, and the order the leaderboards ranked by then (by score, which is not the
 * default now). Such a job is queued, kept or run by later versions.
 */
export function sampleJobWithEarlierBoard(styleId: string): ExportJob {
  const job = sampleExportJob();
  const style = BUILTIN_STYLES.styles.find((entry) => entry.id === styleId);
  if (style === undefined) throw new Error(`no style ${styleId}`);
  const later = ['listMode', 'anchor', 'scrollTime'];
  for (const track of job.timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind !== 'element' || clip.type !== 'leaderboard') continue;
      clip.styleId = styleId;
      clip.options = Object.fromEntries(
        style.options
          .filter((spec) => !later.includes(spec.key))
          .map((spec) => [spec.key, spec.key === 'order' ? 'score' : spec.default]),
      ) as typeof clip.options;
    }
  }
  return job;
}

/** The options of the first leaderboard clip of `timeline`, as stored. */
export function boardOptionsOf(timeline: Pick<EditTimeline, 'video'>): Record<string, unknown> {
  const clip = elementClipsOf(timeline).find((entry) => entry.type === 'leaderboard');
  if (clip === undefined) throw new Error('no leaderboard clip');
  return clip.options;
}
