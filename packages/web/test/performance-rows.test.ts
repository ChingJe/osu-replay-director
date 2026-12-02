import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { Prefs } from '../src/prefs/prefs.ts';
import type { PreviewRateChoice } from '../src/prefs/performance-prefs.ts';
import { previewRateLabel, previewRateNote } from '../src/settings/performance-rows.ts';
import type { SettingsContext } from '../src/settings/settings-context.ts';

const display = vi.hoisted(() => ({ rate: 60 }));
vi.mock('../src/studio/preview/display-rate.ts', async (original) => ({
  ...(await original<typeof import('../src/studio/preview/display-rate.ts')>()),
  currentDisplayRate: () => display.rate,
}));

function contextOf(choice: PreviewRateChoice, exportFps: 30 | 60 | 120 | 240): SettingsContext {
  const prefs: Prefs = {
    ...DEFAULT_PREFS,
    performance: { ...DEFAULT_PREFS.performance, previewRate: choice },
    export: { ...DEFAULT_PREFS.export, video: { ...DEFAULT_PREFS.export.video, fps: exportFps } },
  };
  return { prefs: () => prefs } as unknown as SettingsContext;
}

describe('the preview frame rate row', () => {
  it('names the rates the last two choices follow', () => {
    display.rate = 144;
    const ctx = contextOf(60, 30);
    expect(
      [30, 60, 'export', 'display'].map((c) => previewRateLabel(ctx, c as PreviewRateChoice)),
    ).toEqual([
      '30 fps',
      '60 fps (default)',
      'Match the export (30 fps)',
      'Match display (144 Hz)',
    ]);
  });

  it('says nothing under the default', () => {
    expect(previewRateNote(contextOf(60, 30))).toEqual([]);
  });

  it('warns that 30 fps is less smooth, and that the export is not affected', () => {
    expect(previewRateNote(contextOf(30, 60))).toEqual([
      'Motion in the preview is less smooth. The export is not affected.',
    ]);
    expect(previewRateNote(contextOf('export', 30))).toEqual([
      'Motion in the preview is less smooth. The export is not affected.',
    ]);
  });

  it.each([
    [60, ''],
    [144, '2.4× the drawing work of 60 fps on this 144 Hz display.'],
    [240, '4× the drawing work of 60 fps on this 240 Hz display.'],
  ])('says what following a %i Hz display costs', (hz, text) => {
    display.rate = hz;
    const [line] = previewRateNote(contextOf('display', 30));
    if (hz === 60) expect(line).toBe('This display runs at 60 Hz, so this is the same as 60 fps.');
    else expect(line).toBe(text);
  });

  it('says what following a fast export costs', () => {
    expect(previewRateNote(contextOf('export', 120))).toEqual([
      '2× the drawing work of 60 fps, as the export is 120 fps.',
    ]);
    expect(previewRateNote(contextOf('export', 60))).toEqual([
      'The export is 60 fps, so this is the same as 60 fps.',
    ]);
  });
});
