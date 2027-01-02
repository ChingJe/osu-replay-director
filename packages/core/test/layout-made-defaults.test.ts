// The defaults the product has today may change: what a project stored of its cursor, encoder and
// motion blur is read with those of the release that first stored it.
import { describe, expect, it, vi } from 'vitest';
import type * as Cursor from '../src/auto/auto-cursor.ts';
import type * as Job from '../src/export/job.ts';
import { layoutPresetChanges, madeChangesOf } from '../src/layout-presets/layout-preset-changes.ts';
import type { LayoutPresetParts } from '../src/layout-presets/layout-preset.ts';
import type { MadeChanges } from '../src/layout-presets/made-changes.ts';
import { RELEASED_TUNING } from './released-tuning.ts';

vi.mock('../src/auto/auto-cursor.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof Cursor>();
  const usual = actual.AUTO_CURSOR_DEFAULTS;
  const tuning = { ...usual.tuning, streamJitter: 1.2 };
  return { ...actual, AUTO_CURSOR_DEFAULTS: { ...usual, seed: 3, tuning } };
});
vi.mock('../src/export/job.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof Job>();
  const motionBlur = { enabled: true, frames: 4, shutter: 0.5 };
  const encoder = { kind: 'webcodecs', codec: 'vp9' };
  return {
    ...actual,
    DEFAULT_VIDEO_SETTINGS: { ...actual.DEFAULT_VIDEO_SETTINGS, motionBlur, encoder },
  };
});

const CONTEXT = {
  structure: { gameplay: null, scenes: {}, videoEnd: 0 },
  frameMs: 1000 / 60,
  shape: 'horizontal' as const,
};

const parts = (seed: number, streamJitter: number, made: boolean): LayoutPresetParts =>
  ({
    cursor: {
      auto: {
        style: 'lazer',
        keys: 'hybrid',
        seed,
        tuning: { ...RELEASED_TUNING, streamJitter },
      },
    },
    export: {
      video: {
        width: 1920,
        height: 1080,
        fps: 60,
        quality: 'high',
        encoder: { kind: 'webcodecs', codec: 'h264', ...(made && { hardware: 'software' }) },
        motionBlur: { enabled: made, frames: made ? 4 : 8, shutter: 1 },
      },
      fileNameTemplate: '{title}',
    },
  }) as never;

const SAVED = parts(2, 1, false);

const STORED: MadeChanges = {
  'cursor:options': '81470615a90dabca',
  'export:encoder': '1ddb05dd0dae0bb0',
  'export:encoderOptions': '1f34a1d2e36dbed7',
  'export:motionBlur': '310ca2630bc87ed2',
  'export:motionBlurOptions': '4ed477fafee5bc9b',
};

describe('a project stored before product defaults changed', () => {
  it('has the digests it had then', () => {
    expect(madeChangesOf(SAVED, parts(3, 1, true), CONTEXT)).toEqual(STORED);
  });

  it('lists nothing of what was not touched, and a change to the new default', () => {
    const told = (now: LayoutPresetParts) =>
      layoutPresetChanges(SAVED, now, CONTEXT, undefined, STORED).map(({ label }) => label);
    expect(told(parts(3, 1, true))).toEqual([]);
    expect(told(parts(3, 1.2, true))).toEqual(['Auto cursor options']);
  });
});
