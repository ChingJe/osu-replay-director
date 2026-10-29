/**
 * The pure parts of drawing an export: the progress it reports, the HUD's numbers running on
 * across a cut, and whether an export asks for pp at all.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_PROGRAM_SETTINGS, buildProgram, defaultLayout } from '@ord/core';
import type { ProgramTimeline } from '@ord/core';
import { exportNeedsPerformance } from '../src/export/export-load.ts';
import { carryHud, hudNumbers } from '../src/export/hud-carry.ts';
import { ProgressMeter } from '../src/export/progress-meter.ts';
import type { HudState } from '../src/render/types.ts';

describe('ProgressMeter', () => {
  it('reports at most 4 times a second, and at once on a new phase', () => {
    const meter = new ProgressMeter(100);
    expect(meter.due(1000)).toBe(true);
    expect(meter.due(1100)).toBe(false);
    expect(meter.due(1249)).toBe(false);
    expect(meter.due(1250)).toBe(true);
    meter.enter('video');
    expect(meter.due(1260)).toBe(true);
  });

  it('measures the speed over the last 3 seconds and the time left at it', () => {
    const meter = new ProgressMeter(1000);
    meter.enter('video');
    expect(meter.progress()).toEqual({
      phase: 'video',
      frame: 0,
      frames: 1000,
      renderFps: null,
      etaSeconds: null,
    });
    // 10 fps for 5 s, then 50 fps for 3 s: the speed is the last 3 seconds'.
    let time = 0;
    let frame = 0;
    meter.drawn(frame, time);
    for (const [count, step] of [
      [50, 100],
      [150, 20],
    ] as const) {
      for (let i = 0; i < count; i++) {
        frame++;
        time += step;
        meter.drawn(frame, time);
      }
    }
    const progress = meter.progress();
    expect(progress.frame).toBe(200);
    expect(progress.renderFps).toBeCloseTo(50, 0);
    expect(progress.etaSeconds).toBeCloseTo(800 / 50, 0);
  });
});

function hud(
  score: number,
  combo: number,
  accuracy: number,
  misses: number,
  pp: number | null = null,
): HudState {
  return {
    score,
    combo,
    accuracy,
    health: misses > 2 ? 0.5 : 1,
    widgets:
      pp === null
        ? null
        : {
            time: 0,
            progress: { fraction: 0.5, elapsedMs: 1000, totalMs: 2000, intro: false },
            bpm: 180,
            stars: pp / 100,
            pp: { current: pp, fc: 500, ss: 600 },
            health: misses > 2 ? 0.5 : 1,
            grade: 'A',
            strainPosition: 0.5,
            leaderboard: null,
            failed: false,
          },
    showSkip: false,
    countdown: null,
    songProgress: null,
    keys: { labels: ['K1', 'K2'], down: [false, false], counts: [0, 0] },
    hitError: { unstableRate: null, marks: [] },
    judgements: { count300: 10, count100: 2, count50: 0, countMiss: misses },
  };
}

describe('carryHud', () => {
  it('runs the numbers from where the cut was to their values', () => {
    const from = hudNumbers(hud(1000, 10, 0.9, 1));
    const at = hud(3001, 30, 0.95, 3);
    carryHud(at, from, 0.5);
    expect(at).toMatchObject({ score: 2001, combo: 20, accuracy: 0.925 });
    expect(at.judgements).toEqual({ count300: 10, count100: 2, count50: 0, countMiss: 2 });
    expect(at.health).toBe(0.75);
  });

  it('runs the widgets’ numbers too, but not where the play is', () => {
    const from = hudNumbers(hud(1000, 10, 0.9, 1, 100));
    const at = hud(3000, 30, 0.95, 3, 300);
    carryHud(at, from, 0.25);
    expect(at.widgets).toMatchObject({
      stars: 1.5,
      pp: { current: 150, fc: 500, ss: 600 },
      health: 0.875,
      progress: { fraction: 0.5 },
      bpm: 180,
      strainPosition: 0.5,
    });
    // Unknown before the cut: the value as it is.
    const unknown = hud(3000, 30, 0.95, 3, 300);
    carryHud(unknown, { ...from, widgets: { stars: null, pp: null, health: 1 } }, 0.25);
    expect(unknown.widgets).toMatchObject({ stars: 3, pp: { current: 300 } });
  });

  it('leaves them at 0 of the way at the cut and alone once caught up', () => {
    const from = hudNumbers(hud(1000, 10, 0.9, 1));
    const start = hud(3000, 30, 0.95, 3);
    carryHud(start, from, 0);
    expect(start).toMatchObject({ score: 1000, combo: 10, accuracy: 0.9 });
    const end = hud(3000, 30, 0.95, 3);
    carryHud(end, from, 1);
    expect(end).toEqual(hud(3000, 30, 0.95, 3));
  });
});

describe('exportNeedsPerformance', () => {
  const play = { start: 0, end: 60_000, failTime: null, clockRate: 1 };
  const timeline = (scenes: boolean): ProgramTimeline =>
    buildProgram(
      {
        ...DEFAULT_PROGRAM_SETTINGS,
        intro: {
          ...DEFAULT_PROGRAM_SETTINGS.intro,
          playerCard: { enabled: scenes, durationMs: 2000 },
          beatmapCard: { enabled: false, durationMs: 2000 },
        },
        outro: { ...DEFAULT_PROGRAM_SETTINGS.outro, results: { enabled: false, durationMs: 2000 } },
      },
      play,
    );

  it('asks for pp while an element whose style needs it shows, or a scene does', () => {
    const layout = defaultLayout();
    const set = (id: string, visible: boolean) => {
      layout.elements.find((element) => element.id === id)!.visible = visible;
    };
    // The pp widget shows by default.
    expect(exportNeedsPerformance(layout, timeline(false))).toBe(true);
    set('pp', false);
    set('leaderboard', false);
    expect(exportNeedsPerformance(layout, timeline(false))).toBe(false);
    expect(exportNeedsPerformance(layout, timeline(true))).toBe(true);
    set('stars', true);
    expect(exportNeedsPerformance(layout, timeline(false))).toBe(true);
    // Only in the gameplay: an element in another scene is not drawn over the play.
    layout.elements.find((element) => element.id === 'stars')!.scenes = ['results'];
    expect(exportNeedsPerformance(layout, timeline(false))).toBe(false);
  });
});
