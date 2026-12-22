/**
 * The main process's side of the export's measuring mode (`ORD_EXPORT_PROFILE=1`, see
 * `profile.ts` in `@ord/core`): how long each frame took to arrive from the render window and to
 * be taken by ffmpeg's pipe, how many writes were on their way at once, and how late the main
 * process's event loop ran. When the export is done the two sides' tables are written to files.
 */

import { monitorEventLoopDelay } from 'node:perf_hooks';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { profileCsv, profileSummaryText } from '@ord/core';
import type { ProfileSide } from '@ord/core';

/** Nanoseconds in a millisecond (the event loop histogram counts in nanoseconds). */
const NS_PER_MS = 1e6;

/** Milliseconds since 1970 with a fraction, on the clock the render window sends its times on. */
function epochNow(): number {
  return performance.timeOrigin + performance.now();
}

export class MainProfile {
  private readonly arrive: number[] = [];
  private readonly pipe: number[] = [];
  private calls = 0;
  private frames = 0;
  private bytes = 0;
  private inFlight = 0;
  private maxInFlight = 0;
  private readonly loop: ReturnType<typeof monitorEventLoopDelay>;

  constructor() {
    this.loop = monitorEventLoopDelay({ resolution: 5 });
    this.loop.enable();
  }

  /**
   * Runs `write`, the hand-over of `frames` frames of `bytes` bytes to ffmpeg's pipe, and records
   * how long the call took to arrive (`sentAt`: when the render window made it; 0 when not told),
   * how long the pipe took to accept the bytes and how many writes were on their way.
   */
  async measureWrite(
    sentAt: number | undefined,
    frames: number,
    bytes: number,
    write: () => Promise<void>,
  ): Promise<void> {
    const index = this.calls++;
    const received = epochNow();
    this.arrive[index] = sentAt === undefined ? 0 : Math.max(0, received - sentAt);
    this.frames += frames;
    this.bytes += bytes;
    this.inFlight++;
    this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
    const started = performance.now();
    try {
      await write();
    } finally {
      this.pipe[index] = performance.now() - started;
      this.inFlight--;
    }
  }

  /** What was recorded; stops watching the event loop. */
  finish(): ProfileSide {
    this.loop.disable();
    return {
      series: { arrive: this.arrive, pipe: this.pipe },
      counters: {
        calls: this.calls,
        frames: this.frames,
        bytes: this.bytes,
        maxInFlight: this.maxInFlight,
        loopDelayP99Ms: this.loop.percentile(99) / NS_PER_MS,
        loopDelayMaxMs: this.loop.max / NS_PER_MS,
      },
    };
  }

  /** Stops watching the event loop without a report (the export ended some other way). */
  dispose(): void {
    this.loop.disable();
  }
}

/**
 * Writes `export-profile-<id>.txt` (the summary) and `.csv` (a row per frame) into `folder`;
 * resolves to the summary's text.
 */
async function writeProfileFiles(
  folder: string,
  id: string,
  sides: { render: ProfileSide | null; main: ProfileSide | null },
): Promise<string> {
  const summary = profileSummaryText(sides);
  await mkdir(folder, { recursive: true });
  await writeFile(path.join(folder, `export-profile-${id}.txt`), summary);
  await writeFile(path.join(folder, `export-profile-${id}.csv`), profileCsv(sides));
  return summary;
}

/** Measuring mode: writes the profile of the finished job; a failure only logs. */
export async function saveProfile(
  to: {
    readonly profile?: { folder: string; info(message: string): void };
    warn?(message: string, error: unknown): void;
  },
  id: string,
  job: { readonly renderProfile: ProfileSide | null; finishProfile(): ProfileSide | null },
): Promise<void> {
  const { profile } = to;
  if (!profile) return;
  try {
    const summary = await writeProfileFiles(profile.folder, id, {
      render: job.renderProfile,
      main: job.finishProfile(),
    });
    profile.info(`${summary}Written to ${profile.folder}.`);
  } catch (error) {
    to.warn?.('The export profile could not be written.', error);
  }
}
