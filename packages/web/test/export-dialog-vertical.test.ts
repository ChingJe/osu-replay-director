/** The export dialog of a vertical project: its sizes, and the notes on what the platforms do not take. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExportJob } from '@ord/core';
import { cardClipsOf, timelineEnd } from '@ord/core/edit';
import { openExportDialog } from '../src/export-ui/export-dialog.ts';
import { sampleExportJob } from '../../../test-support/export-job.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';

const MINUTE = 60_000;
const SHORT_NOTE = 'Longer than 3 minutes: YouTube will not treat it as a Short';

beforeEach(() => {
  installFakeDom();
  vi.stubGlobal('window', {
    setTimeout: () => 0,
    clearTimeout: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    ord: {
      on: () => () => {},
      invoke: async () => ({ ok: false, error: { code: 'NOT_FOUND', message: 'no' } }),
    },
  });
});

afterEach(() => vi.unstubAllGlobals());

/** A job of a video `lengthMs` long. */
function jobOf(shape: 'horizontal' | 'vertical', lengthMs: number): ExportJob {
  const job = sampleExportJob();
  if (shape === 'vertical') {
    job.timeline.shape = 'vertical';
    Object.assign(job.video, { width: 1080, height: 1920 });
  }
  const last = cardClipsOf(job.timeline).at(-1)!;
  last.duration = lengthMs - last.start;
  expect(timelineEnd(job.timeline)).toBe(lengthMs);
  return job;
}

function open(job: ExportJob, inOut: { in: number | null; out: number | null }): void {
  void openExportDialog(job, {
    marks: { ...inOut, end: timelineEnd(job.timeline) },
    youtube: { on: false, maker: { dispose: () => {} } as never },
    remember: () => {},
    openMixer: () => {},
    missing: () => ({ files: [] }) as never,
    replace: async () => null,
  });
}

const NO_MARKS = { in: null, out: null };
const one = (selector: string): FakeElement => FakeElement.body.querySelector(selector)!;
const note = (): string | null => {
  const node = one('[data-export-short-note]');
  return node.hidden ? null : node.textContent;
};
const rateNote = (): string | null => {
  const node = one('[data-export-rate-note]');
  return node.hidden ? null : node.textContent;
};
const pickRate = (fps: number): void =>
  one(`[data-select="export-fps"] [role="option"][data-value="${fps}"]`).click();
const pick = (range: 'whole' | 'marks'): void =>
  one(`[data-segmented="export-range"] [data-value="${range}"]`).click();
const sizes = (): (string | null)[] =>
  allOf(one('[data-select="export-resolution"]'), '[role="option"]').map((option) =>
    option.getAttribute('data-value'),
  );

describe('the sizes of the export dialog', () => {
  it('are those of the shape of the project, with the job’s own chosen', () => {
    open(jobOf('vertical', MINUTE * 2), NO_MARKS);
    expect(sizes()).toEqual(['720x1280', '1080x1920', '1440x2560', '2160x3840']);
    expect(one('[data-select="export-resolution"] .val').textContent).toBe('1080 × 1920');
  });

  it('stay the horizontal ones in a horizontal project', () => {
    open(jobOf('horizontal', MINUTE * 2), NO_MARKS);
    expect(sizes()).toEqual(['1280x720', '1920x1080', '2560x1440', '3840x2160']);
  });
});

describe('the note on a video too long for a Short', () => {
  it('shows from the first frame past 3 minutes, and Export stays usable', () => {
    open(jobOf('vertical', 3 * MINUTE), NO_MARKS);
    expect(note()).toBeNull();
    installFakeDom();
    open(jobOf('vertical', 3 * MINUTE + 1000 / 60), NO_MARKS);
    expect(note()).toBe(SHORT_NOTE);
    expect(one('[data-export-action="export"]').disabled).toBe(false);
  });

  it('is about what is written: it follows the range', () => {
    // A third of a frame in the marks: exactly 3 minutes that floats cannot write exactly.
    const start = 10_000 / 3;
    open(jobOf('vertical', 5 * MINUTE), { in: start, out: start + 3 * MINUTE });
    expect(note()).toBe(SHORT_NOTE);
    pick('marks');
    expect(note()).toBeNull();
    pick('whole');
    expect(note()).toBe(SHORT_NOTE);
  });

  it('shows for a range that is itself too long', () => {
    open(jobOf('vertical', 5 * MINUTE), { in: MINUTE, out: null });
    pick('marks');
    expect(note()).toBe(SHORT_NOTE);
  });

  it('never shows for a horizontal video', () => {
    open(jobOf('horizontal', 5 * MINUTE), NO_MARKS);
    expect(note()).toBeNull();
  });
});

describe('the note on a frame rate Reels and Threads do not take', () => {
  it('shows above 60 fps, follows the choice, and Export stays usable', () => {
    open(jobOf('vertical', 2 * MINUTE), NO_MARKS);
    const shown = [30, 60, 120, 240, 60].map((fps) => {
      pickRate(fps);
      expect(one('[data-export-action="export"]').disabled).toBe(false);
      return rateNote();
    });
    const text = 'Reels and Threads take 60 fps at most';
    expect(shown).toEqual([null, null, text, text, null]);
  });

  it('stands beside the one on the length', () => {
    const job = jobOf('vertical', 5 * MINUTE);
    job.video.fps = 120;
    open(job, NO_MARKS);
    expect([note(), rateNote()]).toEqual([SHORT_NOTE, 'Reels and Threads take 60 fps at most']);
  });

  it('never shows for a horizontal video', () => {
    const job = jobOf('horizontal', 5 * MINUTE);
    job.video.fps = 240;
    open(job, NO_MARKS);
    expect([note(), rateNote()]).toEqual([null, null]);
  });
});
