/**
 * The pure parts of drawing an export: the progress it reports, and whether an export asks for
 * pp at all.
 */
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { builtinSceneChoices } from '@ord/core';
import { afterEach, describe, expect, it } from 'vitest';
import { validateStylePack } from '@ord/core';
import {
  DEFAULT_TIMELINE_RULES,
  applyEdit,
  buildEditTimeline,
  elementClipsOf,
} from '@ord/core/edit';
import type { EditTimeline, PlayFacts } from '@ord/core/edit';
import { exportNeedsPerformance } from '../src/export/export-load.ts';
import { currentStyles, setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import { ProgressMeter } from '../src/export/progress-meter.ts';
import { editContext } from './project-fixtures.ts';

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

  it('says in every report that the export started again in software, when it did', () => {
    const meter = new ProgressMeter(100, true);
    meter.enter('video');
    meter.drawn(10, 0);
    expect(meter.progress()).toMatchObject({ phase: 'video', frame: 10, softwareRetry: true });
    expect(new ProgressMeter(100).progress()).not.toHaveProperty('softwareRetry');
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
  const context = () => ({ ...editContext(facts), styles: currentStyles() });
  const apply = (timeline: EditTimeline, edit: Parameters<typeof applyEdit>[1]): EditTimeline => {
    const result = applyEdit(timeline, edit, context());
    if (!result.ok) throw new Error(result.reason);
    return result.timeline;
  };
  /** The default look's time line, with or without the player card. */
  const timeline = (scenes: boolean): EditTimeline =>
    buildEditTimeline({
      cards: builtinSceneChoices(),
      rules: {
        ...DEFAULT_TIMELINE_RULES,
        intro: {
          ...DEFAULT_TIMELINE_RULES.intro,
          playerCard: { enabled: scenes, duration: 2000 },
          beatmapCard: { enabled: false, duration: 2000 },
        },
        outro: { ...DEFAULT_TIMELINE_RULES.outro, results: { enabled: false, duration: 2000 } },
      },
      tracks: DEFAULT_PRESET_TRACKS,
      facts,
    });
  /** `timeline` without the clips of `types`. */
  const without = (timeline: EditTimeline, types: readonly string[]): EditTimeline =>
    apply(timeline, {
      op: 'delete',
      clips: elementClipsOf(timeline)
        .filter((clip) => types.includes(clip.type))
        .map((clip) => clip.id),
      alone: true,
    });
  /** `timeline` with the clips of `type` in style `styleId`. */
  const restyled = (timeline: EditTimeline, type: string, styleId: string): EditTimeline =>
    apply(timeline, {
      op: 'setLook',
      clips: elementClipsOf(timeline)
        .filter((clip) => clip.type === type)
        .map((clip) => clip.id),
      styleId,
    });

  it('asks for pp while an element clip whose style needs it is there, or a scene is', () => {
    // The pp widget and the leaderboard show by default.
    expect(exportNeedsPerformance(timeline(false))).toBe(true);
    const quiet = without(timeline(false), ['pp', 'leaderboard']);
    expect(exportNeedsPerformance(quiet)).toBe(false);
    expect(exportNeedsPerformance(without(timeline(true), ['pp', 'leaderboard']))).toBe(true);
    const stars = apply(quiet, { op: 'addElement', type: 'stars', at: 0 });
    expect(exportNeedsPerformance(stars)).toBe(true);
  });

  describe('with a style pack', () => {
    afterEach(() => setInstalledPacks([]));

    const install = (text: string, type = 'score'): string => {
      const result = validateStylePack(
        {
          format: 'osu-replay-director/style',
          formatVersion: 1,
          id: `test:${type}.reads`,
          type,
          name: 'Reads',
          version: '1.0.0',
          author: 'tester',
          license: 'CC0-1.0',
          box: { width: 300, height: 80, resize: 'scale' },
          place: { x: 10, y: 10 },
          root: [{ type: 'text', text, x: 0, y: 40, size: 40 }],
        },
        ['style.json'],
      );
      if (!result.ok) throw new Error(result.errors.map((e) => e.message).join('\n'));
      setInstalledPacks([
        { manifest: result.pack.manifest, needs: result.pack.needs, sha256: 'a'.repeat(64) },
      ]);
      return `test:${type}.reads`;
    };

    /** The default look without the pp widget and the leaderboard, its `type` in `styleId`. */
    const quietWith = (styleId: string, type = 'score'): EditTimeline =>
      restyled(without(timeline(false), ['pp', 'leaderboard']), type, styleId);

    it('asks for pp when the pack reads a value that needs them, and not otherwise', () => {
      expect(exportNeedsPerformance(quietWith(install('{pp}')))).toBe(true);
      expect(exportNeedsPerformance(quietWith(install('{stars}')))).toBe(true);
      expect(exportNeedsPerformance(quietWith(install('{beat.index} {count.sliderBreak}')))).toBe(
        false,
      );
    });

    it('loads what the built-in element that shows the value loads', () => {
      // The built-in style of each kind of element shows these values: the player's profile,
      // the leaderboard, the strain graph and the grade (which needs no calculation).
      const cases: { type: string; text: string; performance: boolean }[] = [
        { type: 'playerInfo', text: '{player.globalRank}', performance: false },
        { type: 'leaderboard', text: '{leaderboard.liveRank}', performance: true },
        { type: 'strainGraph', text: '{strains.position}', performance: true },
        { type: 'accuracy', text: '{grade}', performance: false },
        { type: 'stars', text: '{stars}', performance: true },
      ];
      for (const { type, text, performance } of cases) {
        const styleId = install(text, type);
        const base = without(timeline(false), ['pp', 'leaderboard']);
        const has = elementClipsOf(base).some((clip) => clip.type === type);
        const shown = has ? base : apply(base, { op: 'addElement', type: type as 'stars', at: 0 });
        expect(exportNeedsPerformance(restyled(shown, type, styleId)), type).toBe(performance);
        // The same element in its built-in style gives the same answer.
        const builtIn = type === 'leaderboard' ? timeline(false) : shown;
        expect(exportNeedsPerformance(builtIn), type).toBe(performance);
      }
    });
  });
});
