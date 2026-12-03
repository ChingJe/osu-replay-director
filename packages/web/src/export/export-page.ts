/**
 * The export page, which is the hidden render window's page (`export.html`): it shows nothing, and
 * takes jobs from the main process (`exportWorker.next`, again on `exportWorker.wake`) and runs
 * each: load (`loadExport`), check the encoder, mix the audio (`exportAudio`: `planMix`, `mixBlocks`,
 * `LoudnessMeter`), encode it block by block, draw and encode every frame, then
 * `exportWorker.finish` (with what the video draws otherwise than the job says, as warnings). Progress goes out at most 4 times a second (`exportWorker.progress`);
 * when its answer says the job was cancelled, or anything fails, the run stops, releases the
 * renderer and calls `exportWorker.fail` with a message for the user.
 *
 * The page also builds the job of a replay with the user's own settings for the command line
 * (`window.ordExportPage.replayJob`, called by the main process): the settings are kept by the
 * page, where only it can read them. Its profile pictures are those a playback of the replay
 * would show.
 */

import { EXPORT_AUDIO_CHANNELS, EXPORT_SAMPLE_RATE, MAX_EXPORT_WARNINGS } from '@ord/core';
import type { ExportOnline, ExportPageApi, ExportWork, PeakLimitedLoudness } from '@ord/core';
import type { EditTimeline } from '@ord/core/edit';
import { IpcCallError, bridge, call, onEvent } from '../ipc.ts';
import { PlayLoadError } from '../playback/load.ts';
import { askThrough, loadPlayOnline } from '../playback/online-play.ts';
import { boxOnStyleChange, sizeKeepsAspect } from '../render/hud/hud-styles.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';
import { leaderboardQuery } from '../playback/widget-sources.ts';
import { timelineNeedsScenes } from './job-online.ts';
import { initPrefs, loadPrefs } from '../prefs/prefs-store.ts';
import type { PerformancePrefs } from '../prefs/performance-prefs.ts';
import { buildExportJob } from './build-job.ts';
import { exportPlayFacts, loadExportPlay } from './export-play.ts';
import { openJobProject } from './job-project.ts';
import {
  projectFromParts,
  prefsFromParts,
  skinFromParts,
} from '../layout-presets/layout-preset-look.ts';
import { projectOf } from '../project/project.ts';
import { createExportEncoder } from './encode/video-encoder.ts';
import type { ExportEncoder, ExportSink } from './encode/video-encoder.ts';
import type { Pcm } from './audio/mix-types.ts';
import { exportAudio } from './export-audio.ts';
import { openFrameSender } from './frame-sender.ts';
import type { FrameSender } from './frame-sender.ts';
import type { ExportAudioOptions } from './export-audio.ts';
import { ExportFailure } from './export-failure.ts';
import { loadExport } from './export-load.ts';
import type { LoadedExport } from './export-load.ts';
import { createFrameRenderer } from './frame-renderer.ts';
import { describeError, jobNote } from './job-note.ts';
import type { FrameRenderer } from './frame-renderer.ts';
import { createProfiler } from './export-profile.ts';
import { ProgressMeter } from './progress-meter.ts';
import { refreshAssets } from '../assets/asset-catalogue.ts';
import {
  AudioRecorder,
  exposeExportHook,
  recordAudioHash,
  recordFrameHash,
  recordMixPlan,
} from './test-hook.ts';

declare global {
  interface Window {
    ordExportPage?: ExportPageApi;
  }
}

/** The job was cancelled (the answer of `exportWorker.progress`). */
class CancelledError extends Error {}

/** The message for the user when a job fails: never a path. */
function failureMessage(error: unknown): string {
  if (error instanceof CancelledError) return 'The export was cancelled.';
  if (error instanceof PlayLoadError || error instanceof ExportFailure) return error.message;
  if (error instanceof IpcCallError && error.code !== null) return error.message;
  return 'The video could not be made: something unexpected went wrong.';
}

/** The `exportWorker.*` calls of job `id` an encoder makes. */
function workerSink(id: string, profiling: boolean, frames: FrameSender | null): ExportSink {
  return {
    writeFile: async (position, data) => {
      await call('exportWorker.writeFile', { id, position, data });
    },
    writeAudio: async (position, data) => {
      await call('exportWorker.writeAudio', { id, position, data });
    },
    startFfmpeg: async (format, threads) => {
      await call('exportWorker.startFfmpeg', { id, format, threads });
    },
    // Measuring: the main process learns how long the call took to arrive.
    writeFrames: (data) =>
      frames
        ? frames.send(id, data, profiling)
        : Promise.reject(new Error('This job does not send frames to ffmpeg.')),
  };
}

/** What a test build does with the sound each media file handed to the mixer: keeps its fingerprint. */
function mediaSoundRecorder(id: string): NonNullable<ExportAudioOptions['onMediaSound']> {
  return (hash, sound) => recordAudioHash(id, `media:${hash}`, sound);
}

/** The ffmpeg settings (frames in flight, threads) as they are now. */
async function ffmpegPerformance(): Promise<PerformancePrefs> {
  await initPrefs({ peek: true });
  return loadPrefs().performance;
}

/** Runs one job to its end; never rejects. */
async function runJob(work: ExportWork): Promise<void> {
  const { id, job } = work;
  const note = jobNote(id);
  const profiler = createProfiler(work.profile === true);
  let meter = new ProgressMeter(0);
  const abort = new AbortController();
  /** Reports the progress (when due, unless `now`); throws once the job was cancelled. */
  const report = async (now = false): Promise<void> => {
    if (!meter.due(performance.now()) && !now) return;
    const answer = await call('exportWorker.progress', { id, progress: meter.progress() });
    if (answer.cancelled) {
      abort.abort();
      throw new CancelledError();
    }
  };
  let encoder: ExportEncoder | null = null;
  let frameSender: FrameSender | null = null;
  let renderer: FrameRenderer | null = null;
  let loaded: LoadedExport | null = null;
  try {
    await report(true);
    loaded = await loadExport(job);
    exposeExportHook(id, loaded);
    note(
      `loaded: ${loaded.frameCount} frames from frame ${loaded.firstFrame}, ` +
        `${loaded.warnings.length} warnings`,
    );
    meter = new ProgressMeter(loaded.frameCount);
    // Read again: the main window may have changed it since the last job.
    const { ffmpegFramesInFlight: framesInFlight, ffmpegThreads } = await ffmpegPerformance();
    // Frames for ffmpeg go over a channel of their own, from a worker (see `openFrameSender`).
    if (job.video.encoder.kind === 'ffmpeg') frameSender = await openFrameSender(bridge());
    // Checked before anything is mixed or drawn: an unsupported encoder fails at once.
    encoder = await createExportEncoder(
      job,
      workerSink(id, profiler.enabled, frameSender),
      (layout) => {
        if (!renderer) throw new Error('No frame renderer.');
        return renderer.frameSource(layout);
      },
      { profiler, framesInFlight, threads: ffmpegThreads },
      { note },
    );
    meter.enter('audio');
    await report(true);
    let peakLimited: PeakLimitedLoudness | null = null;
    const recorder = new AudioRecorder(id, 'mix', EXPORT_SAMPLE_RATE, EXPORT_AUDIO_CHANNELS);
    // The mix goes to the encoder as it is made: no more than a block of it is held.
    const audioEncoder = encoder;
    const sendBlock = async (block: Pcm): Promise<void> => {
      recorder.add(block);
      await audioEncoder.addAudio(block);
    };
    const audioWarnings: string[] = [];
    await exportAudio(loaded, sendBlock, {
      onWarning: (message) => audioWarnings.push(message),
      onPeakLimited: (limited) => {
        peakLimited = limited;
      },
      // A cancel seen here aborts the mix (through `abort`).
      signal: abort.signal,
      onProgress: () => {
        void report().catch(() => {});
      },
      // Only a test build looks at the sound each file handed to the mixer.
      ...(__ORD_TEST_HOOKS__
        ? { onMediaSound: mediaSoundRecorder(id), onPlan: (plan) => recordMixPlan(id, plan) }
        : {}),
    });
    recorder.finish();
    renderer = await createFrameRenderer(loaded);
    note(`frame renderer ready on ${renderer.adapter ?? 'an unnamed graphics adapter'}`);
    await encoder.endAudio();
    meter.enter('video');
    await report(true);
    const started = performance.now();
    // The frames of the job's range (the whole video without one): the encoder counts from 0.
    for (let index = 0; index < loaded.frameCount; index++) {
      profiler.beginFrame(index);
      const drawing = renderer;
      const frame = loaded.firstFrame + index;
      await profiler.timeAsync('draw', () => drawing.render(frame));
      recordFrameHash(id, index, renderer.canvas);
      await encoder.addFrame(renderer.canvas, index);
      meter.drawn(index + 1, performance.now());
      await report();
    }
    const seconds = (performance.now() - started) / 1000;
    const drew =
      `Drew ${loaded.frameCount} frames in ${seconds.toFixed(1)} s ` +
      `(${(loaded.frameCount / Math.max(seconds, 1e-3)).toFixed(1)} fps).`;
    console.info(drew);
    note(drew);
    meter.enter('finishing');
    await report(true);
    await encoder.finish();
    const rendered = profiler.report();
    if (rendered) await call('exportWorker.profile', { id, render: rendered });
    const warnings = [...loaded.warnings, ...audioWarnings, ...renderer.warnings].slice(
      0,
      MAX_EXPORT_WARNINGS,
    );
    await call('exportWorker.finish', { id, warnings, peakLimited });
  } catch (error) {
    if (!(error instanceof CancelledError) && !abort.signal.aborted) {
      console.error('The export failed:', error);
      note(`error: ${describeError(error)}`);
    }
    encoder?.cancel();
    const message = abort.signal.aborted
      ? failureMessage(new CancelledError())
      : failureMessage(error);
    await call('exportWorker.fail', { id, message }).catch((failed: unknown) =>
      console.error('The failure could not be reported:', failed),
    );
  } finally {
    frameSender?.close();
    renderer?.dispose();
    loaded?.releasePictures();
  }
}

/**
 * What the website tells of the replay `replayId` on the difficulty `md5`, asked once as a
 * playback of it would (with the best scores when `timeline` shows scenes), for a job made
 * without one; nothing without the API.
 */
async function replayOnline(
  replayId: string,
  md5: string,
  timeline: Readonly<EditTimeline>,
): Promise<ExportOnline> {
  const [replays, status] = await Promise.all([
    call('library.listReplays', {}),
    call('osuApi.status', {}).catch(() => null),
  ]);
  const replay = replays.find((candidate) => candidate.id === replayId);
  return loadPlayOnline(askThrough(bridge()), {
    md5,
    playerName: replay?.playerName ?? '',
    replayMods: (replay?.mods ?? []).map((mod) => mod.acronym),
    client: replay?.client ?? 'lazer',
    query: leaderboardQuery(timeline),
    online: status?.state === 'connected',
    topPlays: timelineNeedsScenes(timeline),
    avatars: true,
  });
}

/** Starts the export page; resolves when the page is ready for jobs. */
export async function startExportPage(): Promise<void> {
  // Without the bridge (a plain browser) the export page cannot start.
  const ord = bridge();
  window.ordExportPage = {
    replayJob: async ({ replayId, beatmap, layoutPreset, fps }) => {
      // The settings are read again: the main window may have changed them since the last job.
      await initPrefs({ peek: true });
      const basePrefs = loadPrefs();
      let prefs = basePrefs;
      // The studio's project of the replay, as the player would export it.
      const opened = await openJobProject(replayId, prefs, layoutPreset);
      // The skin and gameplay look are the project's (a layout preset the job is made in gives
      // its own: its clips refer to the layout it is made with).
      let skin = { skinId: opened.look.skinId, gameplay: opened.look.gameplay };
      if (layoutPreset !== undefined) {
        prefs = prefsFromParts(layoutPreset.parts, prefs);
        const given = skinFromParts(layoutPreset.parts, await call('library.listSkins', {}));
        if (given !== null) skin = given.skin;
      }
      // The time line is cut at the frames of the job's rate, so a rate the user gave is set
      // before the job is made.
      if (fps !== undefined) {
        prefs = { ...prefs, export: { ...prefs.export, video: { ...prefs.export.video, fps } } };
      }
      const source = { kind: 'replay', replayId, beatmap, utcOffset: null } as const;
      const played = await loadExportPlay({ source, look: skin });
      const facts = exportPlayFacts(played);
      let { project } = projectOf(
        opened,
        prefs.export.timeline,
        facts,
        prefs.playback.backgroundDim / 100,
      );
      project = { ...project, ...skin };
      if (layoutPreset !== undefined) {
        project = {
          ...project,
          ...projectFromParts(layoutPreset.parts, project, basePrefs, {
            facts,
            frameMs: 1000 / prefs.export.video.fps,
            styles: currentStyles(),
            boxOnStyleChange,
            keepsAspect: sizeKeepsAspect,
            mediaLengths: new Map(),
            resolvedRects: new Map(),
          }),
        };
      }
      const [assets, online] = await Promise.all([
        refreshAssets(),
        replayOnline(replayId, beatmap.md5, project.timeline),
      ]);
      try {
        return buildExportJob({
          // Made and drawn on this computer: its date in this computer's zone.
          source,
          prefs,
          project,
          assets,
          online,
        });
      } catch (error) {
        // The command line shows the reason; other errors are the page's bugs and reject.
        if (error instanceof ExportFailure) return { error: error.message };
        throw error;
      }
    },
  };
  let running = false;
  let again = false;
  /** Takes jobs until none is due; a wake meanwhile makes it ask once more. */
  const work = async (): Promise<void> => {
    again = true;
    if (running) return;
    running = true;
    try {
      while (again) {
        again = false;
        for (;;) {
          const next = await call('exportWorker.next', {}).catch((error: unknown) => {
            console.error('No export could be taken:', error);
            return null;
          });
          if (next === null) break;
          await runJob(next);
        }
      }
    } finally {
      running = false;
    }
  };
  onEvent(ord, 'exportWorker.wake', () => {
    void work();
  });
  void work();
}
