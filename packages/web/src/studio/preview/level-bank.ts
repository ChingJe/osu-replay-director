/**
 * The peaks the mix worker reports for the sound it mixes, kept for a few seconds so that the
 * page can show the ones of the sound being heard (the worker mixes ahead of the speakers).
 */

import { METER_BLOCK } from '../../export/audio/mix-meter.ts';
import type { ToPage } from './audio-protocol.ts';

/** The levels of one instant: linear peaks (1 is full scale). */
export interface MeterReading {
  /** The whole mix, after the loudness normalisation. */
  readonly master: number;
  /** Each audio track by id. */
  readonly tracks: Readonly<Record<string, number>>;
}

/** How many chunks are kept: about 6 s at 85 ms each. */
const KEPT = 72;

type Report = Extract<ToPage, { type: 'levels' }>;

export class LevelBank {
  private reports: Report[] = [];

  push(report: Report): void {
    this.reports.push(report);
    if (this.reports.length > KEPT) this.reports.splice(0, this.reports.length - KEPT);
  }

  clear(): void {
    this.reports = [];
  }

  /**
   * The peaks of video frame `frame` (at the mix's rate) in the mixing `gen` (the one being heard:
   * after a seek or an edit the older mixing's peaks are for other sound); null when no chunk of it
   * covers the frame.
   */
  at(frame: number, gen: number | null): MeterReading | null {
    if (gen === null) return null;
    for (let i = this.reports.length - 1; i >= 0; i--) {
      const report = this.reports[i]!;
      if (report.gen !== gen) continue;
      const block = Math.floor((frame - report.video) / METER_BLOCK);
      if (block < 0 || block >= report.master.length) continue;
      const tracks: Record<string, number> = {};
      for (const [id, peaks] of Object.entries(report.tracks)) tracks[id] = peaks[block] ?? 0;
      return { master: report.master[block]!, tracks };
    }
    return null;
  }
}
