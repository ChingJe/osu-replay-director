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
 * page, where only it can read them, and the installed style packs are read before each job. Its profile pictures are those a playback of the replay
 * would show.
 */

import {
  EXPORT_AUDIO_CHANNELS,
  EXPORT_SAMPLE_RATE,
  MAX_EXPORT_WARNINGS,
  classicThemeWithAccent,
} from '@ord/core';
import type {
  CardPlaceJudge,
  ExportLocal,
  ExportOnline,
  ExportPageApi,
  ExportWork,
  PeakLimitedLoudness,
} from '@ord/core';
import type { EditTimeline } from '@ord/core/edit';
import { describeError } from '../messages.ts';
import { logToApp } from '../page-log.ts';
import { IpcCallError, bridge, call, onEvent } from '../ipc.ts';
import { PlayLoadError } from '../playback/load.ts';
import { askThrough, loadPlayOnline } from '../playback/online-play.ts';
import { boxOnStyleChange, sizeKeepsAspect } from '../render/hud/hud-styles.ts';
import { currentStyles, setInstalledPacks } from '../render/pack/installed-packs.ts';
import { refreshDrafts } from '../render/pack/draft-packs.ts';
import { refreshStylePacks } from '../project/pack-list.ts';
import { projectBoardQueries } from '../playback/project-boards.ts';
import { timelineNeedsScenes } from './job-online.ts';
import { initPrefs, loadPrefs } from '../prefs/prefs-store.ts';
import type { PerformancePrefs } from '../prefs/performance-prefs.ts';
import { buildExportJob } from './build-job.ts';
import { exportPlayFacts, loadExportPlay } from './export-play.ts';
import type { ExportPlay } from './export-play.ts';
import { judgeCardsOfExportPlay } from './job-card-places.ts';
import { openJobProject } from './job-project.ts';
import { timelineWithStoryboard } from '../project/new-project-media.ts';
import { timelineWithBeatmapVideo } from './job-beatmap-video.ts';
import { listenToImports } from '../assets/import-jobs.ts';
import {
  projectFromParts,
  prefsFromParts,
  skinFromPartsOf,
  withSkinGiven,
} from '../layout-presets/layout-preset-look.ts';
import type { SkinGiven } from '../layout-presets/layout-preset-look.ts';
import { PresetFitter } from '../layout-presets/fit-preset.ts';
import { misfitOf, unreadSkinNotes } from '../project/look-fit.ts';
import { SkinBoxes, skinPicturesOf } from '../layout-presets/skin-boxes.ts';
import { loadLookOf, projectOf } from '../project/project.ts';
import type { Acceleration } from './encode/codecs.ts';
import { encodeWithFallback, hardwareChoiceOf } from './encode/hardware-fallback.ts';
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
import { describeError as errorText, jobNote } from './job-note.ts';
import type { FrameRenderer } from './frame-renderer.ts';
import { createProfiler } from './export-profile.ts';
import { ProgressMeter } from './progress-meter.ts';
import { reportWhile } from './report-while.ts';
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
  if (error instanceof IpcCallError && error.code !== null) return describeError(error);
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
    restartFile: async () => {
      await call('exportWorker.restartFile', { id });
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
  // Set inside `attempt`: the casts keep the checker from taking them for `null` where they are let go of.
  let encoder = null as ExportEncoder | null;
  let frameSender: FrameSender | null = null;
  let renderer = null as FrameRenderer | null;
  let loading: Promise<LoadedExport> | null = null;
  let loaded: LoadedExport | null = null;
  // A cancel (seen by a progress report) also stops the encoder, which may be what is waited for.
  abort.signal.addEventListener('abort', () => encoder?.cancel(), { once: true });
  try {
    await report(true);
    loading = loadExport(job);
    loaded = await reportWhile(loading, () => report(true));
    const ready = loaded;
    exposeExportHook(id, ready);
    note(
      `loaded: ${ready.frameCount} frames from frame ${ready.firstFrame}, ` +
        `${ready.warnings.length} warnings`,
    );
    meter = new ProgressMeter(ready.frameCount);
    // Read again: the main window may have changed it since the last job.
    const { ffmpegFramesInFlight: framesInFlight, ffmpegThreads } = await ffmpegPerformance();
    // Frames for ffmpeg go over a channel of their own, from a worker (see `openFrameSender`).
    if (job.video.encoder.kind === 'ffmpeg') frameSender = await openFrameSender(bridge());
    const sink = workerSink(id, profiler.enabled, frameSender);
    /** What the attempt that made the file leaves for the end of the job. */
    const made: { peakLimited: PeakLimitedLoudness | null; warnings: string[] } = {
      peakLimited: null,
      warnings: [],
    };
    /** One whole attempt: the encoder, the mix, every frame, the end of the file. */
    const attempt = async (acceleration: Acceleration): Promise<void> => {
      // Checked before anything is mixed or drawn: an unsupported encoder fails at once.
      const current = await createExportEncoder(
        job,
        sink,
        (layout) => {
          if (!renderer) throw new Error('No frame renderer.');
          return renderer.frameSource(layout);
        },
        { profiler, framesInFlight, threads: ffmpegThreads },
        { note, acceleration, onWait: () => void report().catch(() => {}) },
      );
      encoder = current;
      meter.enter('audio');
      await report(true);
      let peakLimited: PeakLimitedLoudness | null = null;
      const recorder = new AudioRecorder(id, 'mix', EXPORT_SAMPLE_RATE, EXPORT_AUDIO_CHANNELS);
      // The mix goes to the encoder as it is made: no more than a block of it is held.
      const sendBlock = async (block: Pcm): Promise<void> => {
        recorder.add(block);
        await current.addAudio(block);
      };
      const audioWarnings: string[] = [];
      await exportAudio(ready, sendBlock, {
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
      const drawing = await createFrameRenderer(ready);
      renderer = drawing;
      note(`frame renderer ready on ${drawing.adapter ?? 'an unnamed graphics adapter'}`);
      await current.endAudio();
      meter.enter('video');
      await report(true);
      const started = performance.now();
      // The frames of the job's range (the whole video without one): the encoder counts from 0.
      for (let index = 0; index < ready.frameCount; index++) {
        profiler.beginFrame(index);
        const frame = ready.firstFrame + index;
        await profiler.timeAsync('draw', () => drawing.render(frame));
        recordFrameHash(id, index, drawing.canvas);
        await current.addFrame(drawing.canvas, index);
        meter.drawn(index + 1, performance.now());
        await report();
      }
      const seconds = (performance.now() - started) / 1000;
      const drew =
        `Drew ${ready.frameCount} frames in ${seconds.toFixed(1)} s ` +
        `(${(ready.frameCount / Math.max(seconds, 1e-3)).toFixed(1)} fps).`;
      console.info(drew);
      note(drew);
      meter.enter('finishing');
      await report(true);
      await current.finish();
      made.peakLimited = peakLimited;
      made.warnings = [...audioWarnings, ...drawing.warnings];
    };
    await encodeWithFallback({
      choice: hardwareChoiceOf(job.video.encoder),
      attempt,
      // The graphics card's encoder stopped answering: what the attempt made is let go of, the
      // user is told, and the file is emptied for the attempt in software.
      beforeRetry: async () => {
        note('the hardware encoder stopped responding: starting over with software encoding');
        encoder?.cancel();
        await encoder?.settled?.();
        encoder = null;
        renderer?.dispose();
        renderer = null;
        meter = new ProgressMeter(ready.frameCount, true);
        await report(true);
        await sink.restartFile();
      },
    });
    const rendered = profiler.report();
    if (rendered) await call('exportWorker.profile', { id, render: rendered });
    const warnings = [...ready.warnings, ...made.warnings].slice(0, MAX_EXPORT_WARNINGS);
    await call('exportWorker.finish', { id, warnings, peakLimited: made.peakLimited });
  } catch (error) {
    if (!(error instanceof CancelledError) && !abort.signal.aborted) {
      console.error('The export failed:', error);
      logToApp('error', 'The export failed.', error);
      note(`error: ${errorText(error)}`);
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
    // Cancelled while it loaded: the load is waited for here, so that what it loads is let go of
    // and it is over before the next job's.
    loaded ??= (await loading?.catch(() => null)) ?? null;
    loaded?.releasePictures();
    loaded?.play.play.data.storyboard?.textures.destroy();
  }
}

/**
 * What the website tells of the replay `replayId` on the difficulty `md5`, asked once as a
 * playback of it would (with the best scores when `timeline` shows scenes), for a job made
 * without one; nothing without the API.
 */
async function replayOnline(
  replayId: string,
  beatmap: { setId: string; md5: string },
  timeline: Readonly<EditTimeline>,
  played: ExportPlay,
): Promise<{
  online: ExportOnline;
  local: ExportLocal | null;
  drawsPlace: CardPlaceJudge | undefined;
}> {
  const { md5 } = beatmap;
  const [replays, status] = await Promise.all([
    call('library.listReplays', {}),
    call('osuApi.status', {}).catch(() => null),
  ]);
  const replay = replays.find((candidate) => candidate.id === replayId);
  const playerName = replay?.playerName ?? '';
  let drawsPlace: CardPlaceJudge | undefined;
  const loaded = await loadPlayOnline(askThrough(bridge()), {
    md5,
    playerName,
    replayMods: (replay?.mods ?? []).map((mod) => mod.acronym),
    client: replay?.client ?? 'lazer',
    // The boards of the cards that draw no place are not asked for: the cards are judged from
    // the play's data, as the playback does when it starts.
    queries: async (parts) => {
      drawsPlace = await judgeCardsOfExportPlay(timeline, {
        bridge: bridge(),
        played,
        beatmapKey: beatmap,
        online: parts,
        playerName,
      });
      return projectBoardQueries(timeline, null, undefined, drawsPlace);
    },
    online: status?.state === 'connected',
    topPlays: timelineNeedsScenes(timeline),
    avatars: true,
    replayId,
  });
  return { ...loaded, drawsPlace };
}

/** Starts the export page; resolves when the page is ready for jobs. */
export async function startExportPage(): Promise<void> {
  // Without the bridge (a plain browser) the export page cannot start.
  const ord = bridge();
  // The beatmap's video of a new project is brought into the library while a job is made.
  listenToImports(ord);
  window.ordExportPage = {
    replayJob: async ({ replayId, beatmap, layoutPreset, fps }) => {
      // The settings are read again: the main window may have changed them since the last job.
      await initPrefs({ peek: true });
      // So are the installed style packs: the window's registry holds those of the job it ran
      // last (`loadExport`), and a pack installed since is drawn here as in the studio. A list
      // that cannot be read leaves the application's own styles, and the user is told.
      /** What the user is told of how the job was made (the command line writes it out). */
      const notes: string[] = [];
      await refreshStylePacks().catch((error: unknown) => {
        console.error('The installed style packs could not be read:', error);
        setInstalledPacks([]);
        notes.push(
          'The installed style packs could not be read, so their elements are drawn in the default styles.',
        );
      });
      // The drafts of the style folders a project may be drawn in are known too, or its clips
      // would be drawn in the default styles; a list that cannot be read is told the same way.
      await refreshDrafts().catch((error: unknown) => {
        console.error('The drafts of the style folders could not be read:', error);
        notes.push(
          'The style folders could not be read, so their elements are drawn in the default styles.',
        );
      });
      const basePrefs = loadPrefs();
      let prefs = basePrefs;
      // The studio's project of the replay, as the player would export it.
      const opened = await openJobProject(replayId, prefs, layoutPreset).catch((error: unknown) => {
        if (error instanceof ExportFailure) return error;
        throw error;
      });
      if (opened instanceof ExportFailure) return { error: opened.message };
      // The play is loaded with the look of the project's first playfield and its intro skip (a
      // layout preset the job is made in gives its own: its clips refer to the layout it is made
      // with).
      let skin: SkinGiven = {
        seed: { ...opened.seed, look: loadLookOf(opened) },
        skipIntro: opened.look.skipIntro,
      };
      let presetSkin: SkinGiven | null = null;
      if (layoutPreset !== undefined) {
        prefs = prefsFromParts(layoutPreset.parts, prefs);
        const given = await skinFromPartsOf(layoutPreset.parts, () =>
          call('library.listSkins', {}),
        );
        if (given !== null) {
          presetSkin = given.skin;
          skin = given.skin;
        }
      }
      // The time line is cut at the frames of the job's rate, so a rate the user gave is set
      // before the job is made.
      if (fps !== undefined) {
        prefs = { ...prefs, export: { ...prefs.export, video: { ...prefs.export.video, fps } } };
      }
      const source = { kind: 'replay', replayId, beatmap, utcOffset: null } as const;
      const played = await loadExportPlay({
        source: { ...source, skipIntro: skin.skipIntro },
        look: skin.seed.look,
      });
      const facts = exportPlayFacts(played);
      const made = projectOf(
        opened,
        prefs.export.timeline,
        facts,
        prefs.playback.backgroundDim / 100,
      );
      let { project } = made;
      if (made.origin === 'rebuilt') {
        notes.push(
          'The timeline kept for this video could not be used; a new one was made from the defaults.',
        );
      }
      // What the edits of a layout preset and the storyboard of a new project are made with.
      const context = {
        facts,
        frameMs: 1000 / prefs.export.video.fps,
        styles: currentStyles(),
        boxOnStyleChange,
        keepsAspect: sizeKeepsAspect,
        mediaLengths: new Map(),
        resolvedRects: new Map(),
        fallbackTheme: classicThemeWithAccent(prefs.export.accent),
        fallbackSkin: skin.seed,
      };
      if (presetSkin !== null) project = { ...project, ...withSkinGiven(project, presetSkin) };
      if (layoutPreset !== undefined) {
        const misfit = misfitOf(layoutPreset, project.timeline);
        if (misfit !== null) return { error: misfit };
        const skins = await call('library.listSkins', {}).catch((): null => null);
        const fitter = new PresetFitter(
          new SkinBoxes(skinPicturesOf(() => played.play.data.manifest)),
          currentStyles,
        );
        await fitter.prepare(layoutPreset, project.timeline, skins ?? []);
        const fitted = fitter.partsFor(layoutPreset, project.timeline, skins ?? []);
        if (fitted === null) throw new Error('The skins of the layout preset were not read.');
        const { parts } = fitted;
        notes.push(...unreadSkinNotes(fitted).map((note) => `Layout preset: ${note}.`));
        project = {
          ...project,
          ...projectFromParts(parts, project, basePrefs, context, undefined, undefined, skins),
        };
        project = { ...project, timeline: fitter.withPictures(parts.tracks, project.timeline) };
      }
      // A new project gets the beatmap's storyboard as the studio's would.
      if (made.origin === 'new') {
        const placed = timelineWithStoryboard({
          project,
          prefs,
          rulesBase: opened.rules ?? prefs.export.timeline,
          context,
        });
        if (placed !== null) project = { ...project, timeline: placed.timeline };
        // ...and its video, which comes later there too (it has to be in the library first).
        const video = await timelineWithBeatmapVideo({
          project,
          data: played.play.data,
          prefs,
          rulesBase: opened.rules ?? prefs.export.timeline,
          context,
        });
        project = { ...project, timeline: video.timeline, media: video.media };
        if (video.note !== null) notes.push(video.note);
      }
      const [assets, { online, local, drawsPlace }] = await Promise.all([
        refreshAssets(),
        replayOnline(replayId, beatmap, project.timeline, played),
      ]);
      try {
        const job = buildExportJob({
          // Made and drawn on this computer: its date in this computer's zone.
          source,
          prefs,
          project,
          assets,
          online,
          local,
          drawsPlace,
        });
        return { job, notes };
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
