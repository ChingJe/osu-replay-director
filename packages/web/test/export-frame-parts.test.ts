/**
 * The pure parts of drawing an export: the progress it reports, and whether an export asks for
 * pp at all.
 */
import { describe, expect, it } from 'vitest';
import { defaultLayout } from '@ord/core';
import type { VideoLayout } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, buildEditTimeline } from '@ord/core/edit';
import type { EditTimeline, PlayFacts } from '@ord/core/edit';
import { exportNeedsPerformance } from '../src/export/export-load.ts';
import { ProgressMeter } from '../src/export/progress-meter.ts';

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

describe('exportNeedsPerformance', () => {
  const facts: PlayFacts = {
    play: { start: 0, end: 60_000, failTime: null, clockRate: 1 },
    previewTime: 30_000,
    songLength: 120_000,
    appears: {},
  };
  const timeline = (layout: VideoLayout, scenes: boolean): EditTimeline =>
    buildEditTimeline({
      rules: {
        ...DEFAULT_TIMELINE_RULES,
        intro: {
          ...DEFAULT_TIMELINE_RULES.intro,
          playerCard: { enabled: scenes, duration: 2000 },
          beatmapCard: { enabled: false, duration: 2000 },
        },
        outro: { ...DEFAULT_TIMELINE_RULES.outro, results: { enabled: false, duration: 2000 } },
      },
      layout,
      tracks: null,
      facts,
    });

  it('asks for pp while an element whose style needs it has a clip, or a scene does', () => {
    const layout = defaultLayout();
    const set = (id: string, visible: boolean) => {
      layout.elements.find((element) => element.id === id)!.visible = visible;
    };
    // The pp widget shows by default.
    expect(exportNeedsPerformance(layout, timeline(layout, false))).toBe(true);
    set('pp', false);
    set('leaderboard', false);
    expect(exportNeedsPerformance(layout, timeline(layout, false))).toBe(false);
    expect(exportNeedsPerformance(layout, timeline(layout, true))).toBe(true);
    set('stars', true);
    expect(exportNeedsPerformance(layout, timeline(layout, false))).toBe(true);
    // Only in a scene the time line does not have: no clip, so nothing is drawn over the play.
    layout.elements.find((element) => element.id === 'stars')!.scenes = ['results'];
    expect(exportNeedsPerformance(layout, timeline(layout, false))).toBe(false);
  });
});
