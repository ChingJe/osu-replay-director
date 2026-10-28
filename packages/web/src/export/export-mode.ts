/**
 * The page's export mode, in the hidden render window (`#export`): instead of the library it
 * takes jobs from the main process (`exportWorker.next`, again on `exportWorker.wake`) and runs
 * each: load (`loadExport`), check the encoder, mix the audio (`exportAudio`: `planMix`, `mix`,
 * `measureLoudness`, `normalizationGain`), encode it, draw and encode every frame, then
 * `exportWorker.finish`. Progress goes out at most 4 times a second (`exportWorker.progress`);
 * when its answer says the job was cancelled, or anything fails, the run stops, releases the
 * renderer and calls `exportWorker.fail` with a message for the user.
 *
 * The page also builds the job of a replay with the user's own settings for the command line
 * (`window.ordExportPage.replayJob`, called by the main process): the settings are kept by the
 * page, where only it can read them.
 */

import type {
  ExportBeatmap,
  ExportJob,
  ExportWork,
  IpcChannel,
  IpcRequest,
  IpcResponse,
  OrdBridge,
} from '@ord/core';
import { IpcCallError } from '../ipc.ts';
import { PlayLoadError } from '../playback/load.ts';
import { loadPrefs } from '../prefs.ts';
import { buildExportJob } from './build-job.ts';
import { createExportEncoder } from './encode/video-encoder.ts';
import type { ExportEncoder, ExportSink } from './encode/video-encoder.ts';
import { exportAudio } from './export-audio.ts';
import { loadExport } from './export-load.ts';
import type { LoadedExport } from './export-load.ts';
import { createFrameRenderer } from './frame-renderer.ts';
import type { FrameRenderer } from './frame-renderer.ts';
import { ProgressMeter } from './progress-meter.ts';
import { exposeExportHook } from './test-hook.ts';

/** What the main process may call on the export page. */
export interface ExportPageApi {
  /** The job of a library replay with the user's settings, as the player's export dialog does. */
  replayJob(request: { replayId: string; beatmap: ExportBeatmap }): ExportJob;
}

declare global {
  interface Window {
    ordExportPage?: ExportPageApi;
  }
}

/** The job was cancelled (the answer of `exportWorker.progress`). */
class CancelledError extends Error {}

type Invoke = <C extends IpcChannel>(channel: C, request: IpcRequest<C>) => Promise<IpcResponse<C>>;

/** The message for the user when a job fails: never a path. */
function failureMessage(error: unknown): string {
  if (error instanceof CancelledError) return 'The export was cancelled.';
  if (error instanceof PlayLoadError) return error.message;
  if (error instanceof IpcCallError && error.code !== null) return error.message;
  return 'The video could not be made: something unexpected went wrong.';
}

/** The `exportWorker.*` calls of job `id` an encoder makes. */
function workerSink(invoke: Invoke, id: string): ExportSink {
  return {
    writeFile: async (position, data) => {
      await invoke('exportWorker.writeFile', { id, position, data });
    },
    writeAudio: async (position, data) => {
      await invoke('exportWorker.writeAudio', { id, position, data });
    },
    startFfmpeg: async (format) => {
      await invoke('exportWorker.startFfmpeg', { id, format });
    },
    writeFrames: async (data) => {
      await invoke('exportWorker.writeFrames', { id, data });
    },
  };
}

/** Runs one job to its end; never rejects. */
async function runJob(invoke: Invoke, work: ExportWork): Promise<void> {
  const { id, job } = work;
  let meter = new ProgressMeter(0);
  const abort = new AbortController();
  /** Reports the progress (when due, unless `now`); throws once the job was cancelled. */
  const report = async (now = false): Promise<void> => {
    if (!meter.due(performance.now()) && !now) return;
    const answer = await invoke('exportWorker.progress', { id, progress: meter.progress() });
    if (answer.cancelled) {
      abort.abort();
      throw new CancelledError();
    }
  };
  let encoder: ExportEncoder | null = null;
  let renderer: FrameRenderer | null = null;
  let loaded: LoadedExport | null = null;
  try {
    await report(true);
    loaded = await loadExport(job);
    exposeExportHook(id, loaded);
    meter = new ProgressMeter(loaded.frameCount);
    // Checked before anything is mixed or drawn: an unsupported encoder fails at once.
    encoder = await createExportEncoder(job, workerSink(invoke, id), () => {
      if (!renderer) throw new Error('No frame renderer.');
      return renderer.readPixels().buffer as ArrayBuffer;
    });
    meter.enter('audio');
    await report(true);
    const pcm = await exportAudio(loaded.play, {
      // A cancel seen here aborts the mix (through `abort`).
      signal: abort.signal,
      onProgress: () => {
        void report().catch(() => {});
      },
    });
    renderer = await createFrameRenderer(loaded);
    await encoder.writeAudio(pcm);
    meter.enter('video');
    await report(true);
    const started = performance.now();
    for (let index = 0; index < loaded.frameCount; index++) {
      await renderer.render(index);
      await encoder.addFrame(renderer.canvas, index);
      meter.drawn(index + 1, performance.now());
      await report();
    }
    const seconds = (performance.now() - started) / 1000;
    console.info(
      `Drew ${loaded.frameCount} frames in ${seconds.toFixed(1)} s ` +
        `(${(loaded.frameCount / Math.max(seconds, 1e-3)).toFixed(1)} fps).`,
    );
    meter.enter('finishing');
    await report(true);
    await encoder.finish();
    await invoke('exportWorker.finish', { id });
  } catch (error) {
    if (!(error instanceof CancelledError) && !abort.signal.aborted) {
      console.error('The export failed:', error);
    }
    encoder?.cancel();
    const message = abort.signal.aborted
      ? failureMessage(new CancelledError())
      : failureMessage(error);
    await invoke('exportWorker.fail', { id, message }).catch((failed: unknown) =>
      console.error('The failure could not be reported:', failed),
    );
  } finally {
    renderer?.dispose();
    if (loaded?.avatarUrl) URL.revokeObjectURL(loaded.avatarUrl);
  }
}

/** Starts the export mode; resolves when the page is ready for jobs. */
export async function startExportMode(bridge: OrdBridge): Promise<void> {
  const invoke: Invoke = async (channel, request) => {
    const result = await bridge.invoke(channel, request);
    if (!result.ok) throw new IpcCallError(result.error.code, result.error.message);
    return result.value;
  };
  window.ordExportPage = {
    replayJob: ({ replayId, beatmap }) =>
      buildExportJob({
        source: { kind: 'replay', replayId, beatmap },
        prefs: loadPrefs(),
        segments: [],
        elements: {},
      }),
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
          const next = await invoke('exportWorker.next', {}).catch((error: unknown) => {
            console.error('No export could be taken:', error);
            return null;
          });
          if (next === null) break;
          await runJob(invoke, next);
        }
      }
    } finally {
      running = false;
    }
  };
  bridge.on('exportWorker.wake', () => {
    void work();
  });
  void work();
}
