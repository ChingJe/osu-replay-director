import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PROGRAM_SETTINGS,
  DEFAULT_TRANSITION,
  buildProgram,
  clipIndexAt,
  elementTimeAtBeatmap,
  elementTimeAtVideo,
  frameTime,
  programFrameAt,
  sceneClip,
  sceneClipTime,
  timelineFromProgram,
} from '../src/index.ts';
import type { PlayExtent, ProgramSettings, Transition } from '../src/index.ts';

/** The default settings with the intro cards on, and `segments` with `transition` after each. */
function settings(
  segments: readonly [number, number][],
  transition: Partial<Transition> = {},
): ProgramSettings {
  const base = structuredClone(DEFAULT_PROGRAM_SETTINGS) as ProgramSettings;
  return {
    ...base,
    segments: segments.map(([start, end]) => ({
      start,
      end,
      transition: { ...DEFAULT_TRANSITION, ...transition },
    })),
  };
}

const PLAY: PlayExtent = { start: -1_500, end: 120_000, failTime: null, clockRate: 1.5 };

describe('the element clock', () => {
  it('starts with the first gameplay clip and runs on through the scenes before it', () => {
    const timeline = buildProgram(settings([]), PLAY);
    const first = timeline.clips.find((clip) => clip.kind === 'gameplay')!;
    expect(first.start).toBeGreaterThan(0);
    expect(elementTimeAtVideo(timeline, first.start)).toBe(0);
    expect(elementTimeAtVideo(timeline, first.start + 250)).toBe(250);
    expect(elementTimeAtBeatmap(timeline, PLAY.start)).toBe(0);
    // DT's beatmap time runs 1.5 times as fast as the video's.
    expect(elementTimeAtBeatmap(timeline, PLAY.start + 1_500)).toBeCloseTo(1_000, 9);
  });

  for (const kind of ['cut', 'fade', 'crossfade', 'fastForward', 'card'] as const) {
    it(`is the export's in the preview across a ${kind} between gameplay clips`, () => {
      const timeline = buildProgram(
        settings(
          [
            [10_000, 20_000],
            [50_000, 60_000],
            [90_000, 95_000],
          ],
          { kind },
        ),
        PLAY,
      );
      // Every frame of 60 fps that shows a gameplay clip: the preview, which shows the frame's
      // beatmap time, reads the clock the export reads from the frame's video time.
      let checked = 0;
      for (let n = 0; frameTime(n, 60) < timeline.durationMs; n++) {
        const videoMs = frameTime(n, 60);
        const frame = programFrameAt(timeline, videoMs);
        if (frame.kind !== 'gameplay') continue;
        expect(elementTimeAtBeatmap(timeline, frame.time)).toBeCloseTo(
          elementTimeAtVideo(timeline, videoMs),
          6,
        );
        checked++;
      }
      expect(checked).toBeGreaterThan(900);
    });
  }

  it('runs on from the clip before a part the video leaves out', () => {
    const timeline = buildProgram(
      settings([
        [10_000, 20_000],
        [50_000, 60_000],
      ]),
      PLAY,
    );
    const second = timeline.clips.findLast((clip) => clip.kind === 'gameplay')!;
    const atEnd = elementTimeAtBeatmap(timeline, 20_000)!;
    // 30 s of beatmap time past the first part, 20 s of video at DT.
    expect(elementTimeAtBeatmap(timeline, 50_000 - 1)! - atEnd).toBeCloseTo((30_000 - 1) / 1.5, 6);
    // From its own start on, the second part's frames are the export's.
    const index = timeline.clips.indexOf(second);
    expect(clipIndexAt(timeline, second.start + 1)).toBe(index);
    expect(elementTimeAtBeatmap(timeline, 50_000)).toBeCloseTo(
      elementTimeAtVideo(timeline, second.start),
      9,
    );
    // Before the first part: from the first.
    expect(elementTimeAtBeatmap(timeline, 0)).toBeCloseTo(-10_000 / 1.5, 6);
  });

  it('has no beatmap mapping without a gameplay clip', () => {
    const timeline = { ...buildProgram(settings([]), PLAY), clips: [] };
    expect(elementTimeAtBeatmap(timeline, 0)).toBeNull();
    expect(elementTimeAtVideo(timeline, 100)).toBe(100);
  });
});

describe('the clock of the scenes', () => {
  const { clips } = timelineFromProgram({
    ...DEFAULT_PROGRAM_SETTINGS,
    failure: { ...DEFAULT_PROGRAM_SETTINGS.failure, effectMs: 3000 },
  });

  it('is the time in the scene clip, and in the failure clip for the failure card', () => {
    expect(sceneClip(clips, 'playerCard')).toEqual({ id: 'player-card', offset: 0 });
    expect(sceneClip(clips, 'results')).toEqual({ id: 'results', offset: 0 });
    // The failure card follows the effect in its clip.
    expect(sceneClip(clips, 'failCard')).toEqual({ id: 'fail', offset: 3000 });
    expect(sceneClipTime(clips, 'failCard', 250)).toBe(3250);
    expect(sceneClipTime(clips, 'results', 250)).toBe(250);
    expect(sceneClip([], 'results')).toBeNull();
    expect(sceneClipTime([], 'results', 250)).toBe(250);
  });
});
