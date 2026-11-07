// End-to-end checks of exported real replays (local data: the plays of `pp/plays.manifest.json`,
// which the engine reproduces exactly, and their beatmap sets from the stable Songs folder),
// at 720p60 to keep them short:
//
// - Sync: the hit sounds of a stable DT play, exported with both encoders, and of an HT play.
//   The music is silent and the beatmap's own samples are left out, so that each isolated
//   circle hit is a clear onset in the decoded audio. Every onset must be within one frame of
//   the frame where the engine hits the circle (and of the hit's exact time), with the
//   container's timestamps of both streams taken into account.
// - Results: a lazer play, a stable NC play, the HT play and a failed stable play, each a short
//   segment with the results card (the failed one across its fail, with the failure effect and
//   card): the card's counts and combo must be the replay's header values, the video and audio
//   as long as the frames, and the normalised audio near the loudness target.
//
// A few frames of each are written as PNGs to `test-results/e2e/export-real-checks`
// (`ORD_EXPORT_FRAMES_DIR` names another folder) to be looked at.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { clockRate, parseOsr } from '@ord/core';
import type {
  ExportJob,
  ExportQueueItem,
  GameEvent,
  ProcessedBeatmap,
  Replay,
  SceneData,
} from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { editTimelineOf, longPlayFacts, programClipsOf } from '../test-support/edit-timeline.ts';
import { sampleExportJob } from '../test-support/export-job.ts';
import { FFMPEG, FFPROBE, describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { LOCAL_FILES, describeWithLocalData } from '../test-support/local-data.ts';
import {
  playReplayPath,
  readPlaysManifest,
  stableSongsFolder,
} from '../test-support/plays-manifest.ts';
import type { PlayCase } from '../test-support/plays-manifest.ts';
import { playReplay } from '../test-support/replay-verification.ts';
import {
  exportFramesDir,
  extractFrame,
  importRealPlays,
  probe,
  runExport,
  videoFile,
  watchRenderWindow,
} from './export-run.ts';
import type { ImportedPlay } from './export-run.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { DEFAULT_PROGRAM_SETTINGS, DEFAULT_TRANSITION } from '../test-support/program-settings.ts';
import type { ProgramSettings, ProgramClip } from '../test-support/program-settings.ts';

const TIMEOUT = 900_000;
const FPS = 60;
const FRAME_MS = 1000 / FPS;
const RATE = 48_000;
/** Video length of a sync export's gameplay. */
const SYNC_MS = 8000;
/** The loudness target of the results exports (the default). */
const TARGET_LUFS = -14;
/** The peak ceiling of the normalisation, dBFS. */
const CEILING_DBFS = -1;
/** How far the coded audio may be from the target loudness (AAC and Opus move it a little). */
const LOUDNESS_SLACK_LU = 0.3;
/** How far the coded audio's sample peak may be from the ceiling. */
const PEAK_SLACK_DB = 0.5;

const framesDir = exportFramesDir('export-real-checks');

/** What the render window's test hook keeps of an export (see `web/src/export/test-hook.ts`). */
type ExportSnapshot = NonNullable<Window['__ordTestExports']>['exports'][string];

/** A play of the manifest, played by the engine here as well. */
interface Play {
  name: string;
  replay: Replay;
  beatmapFile: string;
  replayFile: string;
  beatmap: ProcessedBeatmap;
  events: GameEvent[];
  rate: number;
}

function loadPlay(name: string, entry: PlayCase, songs: string): Play {
  const replayFile = playReplayPath(entry.replayFile);
  const beatmapFile = path.join(songs, ...entry.osuPath.split('/'));
  const replay = parseOsr(readFileSync(replayFile));
  const played = playReplay(replay, readFileSync(beatmapFile, 'utf8'));
  // The clock rate is worked out here rather than with core's `clockRate`, so that the sync
  // check does not take the rate from the code it checks.
  const speed = replay.mods.find((mod) => ['DT', 'NC', 'HT', 'DC'].includes(mod.acronym));
  const fallback = speed?.acronym === 'HT' || speed?.acronym === 'DC' ? 0.75 : speed ? 1.5 : 1;
  const setting = speed?.settings?.speed_change;
  const rate = typeof setting === 'number' ? setting : fallback;
  return {
    name,
    replay,
    beatmapFile,
    replayFile,
    beatmap: played.beatmap,
    events: played.events,
    rate,
  };
}

/** Events that make a sound (or end one) near their time. */
function soundTimes(events: readonly GameEvent[]): number[] {
  return events
    .filter((event) => ['judgement', 'sliderPoint', 'comboBreak'].includes(event.type))
    .map((event) => (event as { time: number }).time);
}

/**
 * The circles hit with no other sound from 100 ms (of video time) before to 30 ms after, and
 * outside spinners: their onsets stand alone in the audio.
 */
function isolatedHits(play: Play): number[] {
  const sounds = soundTimes(play.events);
  const spinners = play.beatmap.hitObjects.filter((object) => object.kind === 'spinner');
  const hits: number[] = [];
  for (const event of play.events) {
    if (event.type !== 'judgement' || event.objectKind !== 'circle' || event.result === 0) {
      continue;
    }
    const t = event.time;
    const near = sounds.filter((time) => time > t - 100 * play.rate && time < t + 30 * play.rate);
    if (near.length !== 1) continue;
    if (spinners.some((s) => t > s.time - 200 && t < s.endTime + 500)) continue;
    hits.push(t);
  }
  return hits;
}

/** The start (beatmap ms) of the `lengthMs` of video with the most isolated hits. */
function busiestStart(play: Play, lengthMs: number): number {
  const hits = isolatedHits(play);
  const first = play.beatmap.hitObjects[0]!.time;
  const last = play.beatmap.hitObjects.at(-1)!.endTime;
  const span = lengthMs * play.rate;
  let best = first;
  let most = -1;
  for (let start = first; start + span <= last; start += 500) {
    const count = hits.filter((t) => t >= start + 300 && t <= start + span - 300).length;
    if (count > most) {
      most = count;
      best = start;
    }
  }
  return Math.round(best);
}

function ffprobeJson(args: string[]): unknown {
  const run = spawnSync(FFPROBE, ['-v', 'error', ...args, '-of', 'json'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (run.status !== 0) throw new Error(`ffprobe failed: ${run.stderr}`);
  return JSON.parse(run.stdout);
}

/** The presentation time (ms) of every video frame, and the audio stream's start (ms). */
function timestamps(file: string): { frames: number[]; audioStartMs: number } {
  const frames = ffprobeJson([
    '-select_streams',
    'v:0',
    '-show_entries',
    'frame=best_effort_timestamp_time',
    file,
  ]) as { frames: { best_effort_timestamp_time: string }[] };
  const streams = ffprobeJson(['-show_entries', 'stream=codec_type,start_time', file]) as {
    streams: { codec_type: string; start_time: string }[];
  };
  const audio = streams.streams.find((stream) => stream.codec_type === 'audio');
  return {
    frames: frames.frames.map((frame) => Number(frame.best_effort_timestamp_time) * 1000),
    audioStartMs: Number(audio?.start_time ?? 0) * 1000,
  };
}

/** The audio of `file`, decoded by ffmpeg (edit lists applied) to 48 kHz mono float. */
function decodeAudio(file: string): Float32Array {
  const run = spawnSync(
    FFMPEG,
    [
      '-v',
      'error',
      '-i',
      file,
      '-map',
      '0:a:0',
      '-ac',
      '1',
      '-ar',
      String(RATE),
      '-f',
      'f32le',
      '-',
    ],
    { maxBuffer: 1 << 30 },
  );
  if (run.status !== 0) throw new Error(`ffmpeg failed: ${run.stderr}`);
  const bytes = run.stdout as Buffer;
  return new Float32Array(new Uint8Array(bytes).buffer, 0, bytes.length / 4);
}

/**
 * The first sample (ms of presentation time) within 40 ms of `expectedMs` that rises well above
 * what was sounding just before (the tail of the previous hit); null when nothing does.
 */
function onsetNear(audio: Float32Array, audioStartMs: number, expectedMs: number): number | null {
  const index = (ms: number): number => Math.round(((ms - audioStartMs) / 1000) * RATE);
  const peakIn = (fromMs: number, toMs: number): number => {
    let peak = 0;
    for (let i = Math.max(0, index(fromMs)); i < index(toMs); i++) {
      peak = Math.max(peak, Math.abs(audio[i] ?? 0));
    }
    return peak;
  };
  const before = peakIn(expectedMs - 60, expectedMs - 40);
  const peak = peakIn(expectedMs - 40, expectedMs + 40);
  if (peak < 2 * before) return null;
  const threshold = Math.min(0.5 * peak, Math.max(0.003, 3 * before));
  for (let i = Math.max(0, index(expectedMs - 40)); i <= index(expectedMs + 40); i++) {
    if (Math.abs(audio[i] ?? 0) > threshold) return audioStartMs + (i / RATE) * 1000;
  }
  return null;
}

interface SyncResult {
  hits: number;
  /** Onset minus the hit's exact video time, ms. */
  exact: number[];
  /** Onset minus the presentation time of the first frame that shows the hit, ms. */
  frame: number[];
  missing: number;
}

/** A decoded export: its audio and the presentation times of its streams. */
interface DecodedExport {
  audio: Float32Array;
  audioStartMs: number;
  /** Presentation time of every video frame, ms. */
  frames: number[];
}

function decodeExport(file: string): DecodedExport {
  return { ...timestamps(file), audio: decodeAudio(file) };
}

/** `decoded` with its audio made `shiftMs` later (silence in front), to test the check itself. */
function delayed(decoded: DecodedExport, shiftMs: number): DecodedExport {
  const samples = Math.round((shiftMs / 1000) * RATE);
  const audio = new Float32Array(decoded.audio.length + samples);
  audio.set(decoded.audio, samples);
  return { ...decoded, audio };
}

function measureSync(decoded: DecodedExport, play: Play, clip: ProgramClip): SyncResult {
  if (clip.kind !== 'gameplay') throw new Error('The video does not start with gameplay');
  // The export's own clock rate: beatmap time over video time.
  const rate = (clip.to - clip.from) / clip.duration;
  expect(rate).toBeCloseTo(play.rate, 6);
  const { frames, audioStartMs, audio } = decoded;
  const result: SyncResult = { hits: 0, exact: [], frame: [], missing: 0 };
  for (const t of isolatedHits(play)) {
    if (t < clip.from + 300 * rate || t > clip.to - 300 * rate) continue;
    // Video time of the hit, and the first frame at or after it.
    const video = clip.start + (t - clip.from) / rate;
    const frameIndex = Math.ceil(video / FRAME_MS - 1e-9);
    const shown = frames[frameIndex];
    if (shown === undefined) continue;
    result.hits++;
    const onset = onsetNear(audio, audioStartMs, video);
    if (onset === null) {
      result.missing++;
      continue;
    }
    result.exact.push(onset - video);
    result.frame.push(onset - shown);
  }
  return result;
}

/** The built-in skins' hit sounds (one per sample set), which a sync export plays. */
const HIT_SAMPLES = ['normal', 'soft', 'drum'].map((set) =>
  path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    'packages',
    'builtin-skin',
    'skins',
    'clean',
    `${set}-hitnormal.wav`,
  ),
);

/**
 * How late `onsetNear` finds the start of each hit sample played alone at a known time (the
 * samples start a little after the beginning of their files, and the detector needs part of
 * the attack): the smallest and largest, ms.
 */
function sampleLatency(): { min: number; max: number } {
  const latencies = HIT_SAMPLES.map((file) => {
    const sound = decodeAudio(file);
    // 100 ms of silence, then the sample.
    const audio = new Float32Array(sound.length + RATE / 10);
    audio.set(sound, RATE / 10);
    const onset = onsetNear(audio, 0, 100);
    if (onset === null) throw new Error(`No onset found in ${file}`);
    return onset - 100;
  });
  return { min: Math.min(...latencies), max: Math.max(...latencies) };
}

/** How far the median onset may be from the samples' own latency, ms. */
const MEDIAN_SLACK_MS = 3;

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? Number.NaN;
}

/**
 * What is wrong with a sync measurement: too few hits, hits without an onset, an onset more than
 * a frame from its hit or from the frame showing it, or a median onset that is not the samples'
 * own latency (a steady shift smaller than a frame).
 */
function syncFailures(result: SyncResult, latency: { min: number; max: number }): string[] {
  const failures: string[] = [];
  if (result.hits < 10) failures.push(`only ${result.hits} hits`);
  if (result.missing > 0) failures.push(`${result.missing} hits without an onset`);
  const worst = Math.max(...[...result.exact, ...result.frame].map(Math.abs));
  if (!(worst <= FRAME_MS)) failures.push(`an onset ${worst.toFixed(2)} ms from its hit or frame`);
  const middle = median(result.exact);
  if (!(middle >= latency.min - MEDIAN_SLACK_MS && middle <= latency.max + MEDIAN_SLACK_MS)) {
    failures.push(
      `median onset ${middle.toFixed(2)} ms after the hit, the samples' latency is ` +
        `${latency.min.toFixed(2)}-${latency.max.toFixed(2)} ms`,
    );
  }
  return failures;
}

function summary(values: number[]): string {
  const max = Math.max(...values.map(Math.abs));
  return `median ${median(values).toFixed(2)} ms, max |${max.toFixed(2)}| ms`;
}

/** ffmpeg's integrated loudness (LUFS) and sample peak (dBFS) of `file`'s audio. */
function loudness(file: string): { lufs: number; peakDbfs: number } {
  const run = spawnSync(
    FFMPEG,
    [
      '-v',
      'error',
      '-i',
      file,
      '-map',
      '0:a:0',
      '-af',
      'ebur128=metadata=1:peak=sample,ametadata=print:file=-',
      '-f',
      'null',
      '-',
    ],
    { encoding: 'utf8', maxBuffer: 1 << 28 },
  );
  if (run.status !== 0) throw new Error(`ffmpeg ebur128 failed: ${run.stderr}`);
  const lines = run.stdout.trim().split('\n');
  const last = (key: string): number =>
    Number(lines.findLast((line) => line.startsWith(`${key}=`))?.split('=')[1]);
  const peak = Math.max(last('lavfi.r128.sample_peaks_ch0'), last('lavfi.r128.sample_peaks_ch1'));
  return { lufs: last('lavfi.r128.I'), peakDbfs: 20 * Math.log10(peak) };
}

/** The header's counts as the results card shows them. */
function headerCounts(replay: Replay): SceneData['play']['counts'] {
  if (replay.lazer) {
    const s = replay.lazer.statistics;
    return {
      count300: s.great ?? 0,
      count100: s.ok ?? 0,
      count50: s.meh ?? 0,
      countMiss: s.miss ?? 0,
    };
  }
  const c = replay.counts;
  return { count300: c.n300, count100: c.n100, count50: c.n50, countMiss: c.miss };
}

describeWithLocalData(
  'Checks of exported real replays (local data)',
  [LOCAL_FILES.ppPlaysManifest, LOCAL_FILES.stableInstall],
  () => {
    let launched: LaunchedApp;
    let page: Page;
    let render: { log: string[]; errors: string[] };
    let videos: string;
    const plays = new Map<string, Play>();
    const imported = new Map<string, ImportedPlay>();

    beforeAll(async () => {
      const manifest = await readPlaysManifest();
      const songs = stableSongsFolder();
      const pick = (name: string, test: (entry: PlayCase) => boolean): void => {
        const entry = manifest.cases.find(test);
        if (!entry) throw new Error(`The manifest has no ${name} play`);
        plays.set(name, loadPlay(name, entry, songs));
      };
      const has = (entry: PlayCase, mod: string): boolean =>
        entry.mods.match(/../g)?.includes(mod) ?? false;
      pick('dt', (e) => e.client === 'stable' && !e.failed && has(e, 'DT'));
      pick('ht', (e) => e.client === 'stable' && !e.failed && has(e, 'HT'));
      pick('nc', (e) => e.client === 'stable' && !e.failed && has(e, 'NC'));
      pick('lazer', (e) => e.client === 'lazer' && e.mods === 'NM');
      pick('failed', (e) => e.failed === true);

      launched = await launchApp();
      page = launched.page;
      render = watchRenderWindow(launched);
      const list = [...plays.values()];
      const library = await importRealPlays(launched, list);
      for (const [i, play] of list.entries()) imported.set(play.name, library[i]!);
      videos = path.join(launched.tempDir, 'out');
      await mkdir(framesDir, { recursive: true });
    }, TIMEOUT);

    afterAll(async () => {
      await launched?.close();
    });

    /** The program of `start`–`end` (beatmap ms) and nothing around it. */
    function programOf(start: number, end: number): ProgramSettings {
      return {
        ...DEFAULT_PROGRAM_SETTINGS,
        segments: [{ start, end, transition: { ...DEFAULT_TRANSITION } }],
        intro: {
          ...DEFAULT_PROGRAM_SETTINGS.intro,
          playerCard: { enabled: false, durationMs: 3000 },
          beatmapCard: { enabled: false, durationMs: 3000 },
        },
        outro: { ...DEFAULT_PROGRAM_SETTINGS.outro, results: { enabled: false, durationMs: 3000 } },
      };
    }

    /** A 720p60 job of `name`'s replay playing `program` (`start`–`end` with nothing around it). */
    function jobOf(
      name: string,
      start: number,
      end: number,
      program = programOf(start, end),
      failTime: number | null = null,
    ): ExportJob {
      const { beatmap, replay } = imported.get(name)!;
      const job = sampleExportJob();
      job.source = { kind: 'replay', replayId: replay.id, beatmap, utcOffset: null };
      job.look.skinId = 'builtin:clean';
      job.video = { ...job.video, width: 1280, height: 720, fps: FPS };
      job.timeline = editTimelineOf(program, job, longPlayFacts(clockRate(replay.mods), failTime));
      job.output = { folder: videos, fileNameTemplate: name, range: null };
      return job;
    }

    /** What the render window's test hook kept of the export `item`. */
    async function snapshotOf(item: ExportQueueItem): Promise<ExportSnapshot> {
      const renderWindow = launched.app
        .windows()
        .find((candidate) => candidate.url().includes('/export.html'));
      if (!renderWindow) throw new Error('The render window is gone');
      const snapshot: ExportSnapshot | undefined = await renderWindow.evaluate(
        (id) => window.__ordTestExports?.exports[id],
        item.id,
      );
      if (!snapshot) throw new Error('The test hook has nothing of the export (not a test build?)');
      return snapshot;
    }

    /**
     * Checks the file's streams and lengths against the program the test asked for
     * (`programMs`: the gameplay, effects and cards it set); writes the frames at `seconds` as
     * PNGs.
     */
    function checkFile(
      item: ExportQueueItem,
      snapshot: ExportSnapshot,
      programMs: number,
      seconds: number[],
    ): string {
      expect(item.error).toBeNull();
      const file = videoFile(videos, item);
      const probed = probe(file);
      // Every frame that starts before the program ends.
      const frames = Math.ceil((programMs * FPS) / 1000 - 1e-9);
      expect(snapshot.frameCount).toBe(frames);
      expect(probed.video).toMatchObject({ width: 1280, height: 720, frames });
      expect(probed.audio).toMatchObject({ sampleRate: RATE, channels: 2 });
      const videoSeconds = frames / FPS;
      // The audio is never shorter than the video. It may be longer by up to one audio frame:
      // Opus is coded in 20 ms frames, and the container keeps the padding of the last one.
      const slack = item.job.video.encoder.kind === 'webcodecs' ? 0.02 : 1 / FPS;
      const audioOver = probed.audio!.durationSeconds - videoSeconds;
      expect(audioOver).toBeGreaterThanOrEqual(-1e-6);
      expect(audioOver).toBeLessThanOrEqual(slack + 1e-6);
      const fileOver = probed.durationSeconds - videoSeconds;
      expect(fileOver).toBeGreaterThanOrEqual(-1e-6);
      expect(fileOver).toBeLessThanOrEqual(slack + 1e-6);
      for (const at of seconds) {
        extractFrame(
          file,
          at,
          path.join(framesDir, `${item.job.output.fileNameTemplate}-${at}s.png`),
        );
      }
      console.info(
        `${item.job.output.fileNameTemplate}: ${snapshot.frameCount} frames, video ` +
          `${probed.durationSeconds.toFixed(3)} s, audio ${probed.audio!.durationSeconds.toFixed(3)} s`,
      );
      return file;
    }

    describeWithFfmpeg('the real replays', () => {
      async function syncCheck(name: string, encoder: 'webcodecs' | 'ffmpeg'): Promise<void> {
        const play = plays.get(name)!;
        const start = busiestStart(play, SYNC_MS);
        const job = jobOf(name, start, start + SYNC_MS * play.rate);
        const programMs = SYNC_MS;
        job.output.fileNameTemplate = `sync-${name}-${encoder}`;
        job.look.gameplay.ignoreBeatmapHitsounds = true;
        // Only the hit sounds sound: the music is silenced on every sound track, and the mix is
        // written as it is.
        job.timeline.master = { ...job.timeline.master, normalize: false };
        for (const track of job.timeline.audio) {
          if (track.id === 'card-music') track.volumeDb = -60;
          for (const clip of track.clips) {
            if (clip.kind === 'gameplayAudio') clip.stems = { ...clip.stems, musicDb: -60 };
          }
        }
        if (encoder === 'ffmpeg') {
          job.video.encoder = { kind: 'ffmpeg', encoder: 'libx264', audioBitrate: 256_000 };
        }
        const item = await runExport(page, job);
        const snapshot = await snapshotOf(item);
        const file = checkFile(item, snapshot, programMs, [4]);
        const decoded = decodeExport(file);
        // Every frame at its own time: frame n at n / fps.
        const { frames } = decoded;
        expect(frames.length).toBe(snapshot.frameCount);
        const drift = Math.max(...frames.map((ms, n) => Math.abs(ms - n * FRAME_MS)));
        expect(drift).toBeLessThan(0.5);

        const clip = programClipsOf(job.timeline)[0]!;
        const latency = sampleLatency();
        const result = measureSync(decoded, play, clip);
        console.info(
          `sync ${name} ${encoder} from ${start}: ${result.hits} hits, ${result.missing} without an onset; ` +
            `onset - hit time: ${summary(result.exact)}; onset - hit frame: ${summary(result.frame)}`,
        );
        expect(syncFailures(result, latency)).toEqual([]);
        // The check itself: the same audio made steadily late by less than a frame must fail.
        for (const shiftMs of [8, 15]) {
          const shifted = measureSync(delayed(decoded, shiftMs), play, clip);
          expect(syncFailures(shifted, latency), `${shiftMs} ms late`).not.toEqual([]);
        }
        expect(render.errors).toEqual([]);
      }

      it(
        'keeps the hit sounds of a DT play on their frames (built-in encoder)',
        async () => {
          await syncCheck('dt', 'webcodecs');
        },
        TIMEOUT,
      );

      it(
        'keeps the hit sounds of a DT play on their frames (ffmpeg)',
        async () => {
          await syncCheck('dt', 'ffmpeg');
        },
        TIMEOUT,
      );

      it(
        'keeps the hit sounds of an HT play on their frames',
        async () => {
          await syncCheck('ht', 'webcodecs');
        },
        TIMEOUT,
      );

      async function resultsCheck(name: string): Promise<void> {
        const play = plays.get(name)!;
        const failEvent = play.events.find((event) => event.type === 'failed');
        // 6 s of video in the middle of the play, or up to just after the fail.
        const middle =
          failEvent !== undefined
            ? failEvent.time - 5000 * play.rate
            : (play.beatmap.hitObjects[0]!.time + play.beatmap.hitObjects.at(-1)!.time) / 2;
        const start = Math.round(middle);
        const end = failEvent !== undefined ? start + 8000 * play.rate : start + 6000 * play.rate;
        const plain = programOf(start, Math.round(end));
        const program: ProgramSettings = {
          ...plain,
          outro: { ...plain.outro, results: { enabled: true, durationMs: 3000 } },
          failure: { ...plain.failure, showCard: true, continueToOutro: true },
        };
        const item = await runExport(
          page,
          jobOf(name, start, Math.round(end), program, failEvent?.time ?? null),
        );
        const snapshot = await snapshotOf(item);
        // The gameplay up to the end of the segment (or the fail), the failure effect and card,
        // then the results.
        const { failure } = program;
        // The time line cuts the kept part out of the whole play (which starts at beatmap time 0 at
        // video time 0, with no card before it): a cut snaps to the nearest frame, so the part
        // starts at the snapped video time of its start and keeps its length from there. The end
        // of a play that failed is where the clip ends (not snapped); any other end is cut.
        const frameMs = 1000 / FPS;
        const snapped = (beatmapMs: number): number =>
          Math.round(beatmapMs / play.rate / frameMs) * frameMs;
        const gameplayMs =
          failEvent !== undefined
            ? failEvent.time / play.rate - snapped(start)
            : snapped(Math.round(end)) - snapped(start);
        const programMs =
          gameplayMs + (failEvent !== undefined ? failure.effectMs + failure.cardMs : 0) + 3000;
        const last = programMs / 1000;
        const file = checkFile(item, snapshot, programMs, [1, last - 4.5, last - 1]);

        const results = snapshot.results;
        expect(results).not.toBeNull();
        expect(results!.counts).toEqual(headerCounts(play.replay));
        expect(results!.maxCombo).toBe(play.replay.maxCombo);
        if (play.replay.client === 'stable') expect(results!.score).toBe(play.replay.score);
        expect(results!.failed !== null).toBe(failEvent !== undefined);
        if (failEvent) {
          expect(snapshot.extent.failTime).toBe(failEvent.time);
          expect(programClipsOf(item.job.timeline).map((clip) => clip.kind)).toEqual([
            'gameplay',
            'failEffect',
            'scene',
            'scene',
          ]);
        }

        // Normalised to the target, unless the peak ceiling held the gain back (the codec moves
        // the loudness and the peaks a little).
        const measured = loudness(file);
        console.info(
          `${name}: results ${JSON.stringify(results!.counts)} combo ${results!.maxCombo}, ` +
            `pp ${snapshot.finalPp?.toFixed(2)}; audio ${measured.lufs.toFixed(2)} LUFS, ` +
            `peak ${measured.peakDbfs.toFixed(2)} dBFS`,
        );
        if (Math.abs(measured.lufs - TARGET_LUFS) > LOUDNESS_SLACK_LU) {
          // Only the ceiling may keep a mix from the target: under it, with its peak at -1 dBFS.
          expect(measured.lufs).toBeLessThan(TARGET_LUFS);
          expect(Math.abs(measured.peakDbfs - CEILING_DBFS)).toBeLessThanOrEqual(PEAK_SLACK_DB);
        }
        expect(render.errors).toEqual([]);
      }

      it(
        'shows the header of a lazer play on its results',
        async () => {
          await resultsCheck('lazer');
        },
        TIMEOUT,
      );

      it(
        'shows the header of a stable NC play on its results',
        async () => {
          await resultsCheck('nc');
        },
        TIMEOUT,
      );

      it(
        'shows the header of a stable HT play on its results',
        async () => {
          await resultsCheck('ht');
        },
        TIMEOUT,
      );

      it(
        'shows the header of a failed play on its results',
        async () => {
          await resultsCheck('failed');
        },
        TIMEOUT,
      );
    });
  },
);
