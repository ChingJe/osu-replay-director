/**
 * Which gameplay clip the HUD of each frame of an export belongs to, and with it the spans that
 * decide which elements show: through every kind of transition, an element spanned to the whole
 * of every clip shows exactly as one without spans, and one spanned to a single clip shows in
 * that clip's frames (the transitions into it included) and no others.
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PROGRAM_SETTINGS,
  DEFAULT_TRANSITION,
  buildProgram,
  clipIndexAt,
  programFrameAt,
  programFromTimeline,
  timelineFromProgram,
} from '@ord/core';
import type { ProgramSettings, Timeline, TransitionKind } from '@ord/core';
import { gameplayClipIds, hudClipAt } from '../src/export/hud-clip.ts';
import { gameplaySpans, spanShows } from '../src/render/hud/gameplay-spans.ts';

/** Five parts of the play joined by a fade, a crossfade, a fast-forward and a time skip card. */
function settings(): ProgramSettings {
  const after = (kind: TransitionKind) => ({ ...DEFAULT_TRANSITION, kind });
  return {
    ...DEFAULT_PROGRAM_SETTINGS,
    segments: [
      { start: 1000, end: 5000, transition: after('fade') },
      { start: 8000, end: 12_000, transition: after('crossfade') },
      { start: 15_000, end: 20_000, transition: { ...after('fastForward'), speed: 8 } },
      { start: 30_000, end: 34_000, transition: after('card') },
      { start: 40_000, end: 44_000, transition: after('cut') },
    ],
  };
}

const EXTENT = { start: 0, end: 50_000, failTime: null, clockRate: 1 };

/** Every frame that draws the HUD: its beatmap time, its clip, and what kind of frame it is. */
function hudFrames(timeline: Timeline) {
  const program = buildProgram(programFromTimeline(timeline), EXTENT);
  const ids = gameplayClipIds(timeline);
  const frames: { time: number; clip: string | null; kind: string; half: number }[] = [];
  for (let videoMs = 0; videoMs < program.durationMs; videoMs += 5) {
    const index = clipIndexAt(program, videoMs);
    const frame = programFrameAt(program, videoMs, index);
    const clip = hudClipAt(program, ids, index, videoMs);
    const current = program.clips[index]!;
    const half = (videoMs - current.start) / current.duration < 0.5 ? 0 : 1;
    switch (frame.kind) {
      case 'gameplay':
      case 'fade':
      case 'fastForward':
      case 'card':
        frames.push({ time: frame.time, clip, kind: frame.kind, half });
        break;
      case 'crossfade':
        // One HUD over both sides: the incoming one's, at its time.
        frames.push({ time: frame.to, clip, kind: frame.kind, half });
        break;
      default:
        expect(clip).toBeNull();
    }
  }
  return frames;
}

describe('the HUD of an export’s frames', () => {
  const timeline = timelineFromProgram(settings());
  const ids = gameplayClipIds(timeline);
  const frames = hudFrames(timeline);

  it('belongs to the frame’s clip, the incoming one in transitions but a fade’s first half', () => {
    expect(ids).toEqual(['gameplay-1', 'gameplay-2', 'gameplay-3', 'gameplay-4', 'gameplay-5']);
    expect(frames.every((frame) => frame.clip !== null)).toBe(true);
    const kinds = new Set(frames.map((frame) => frame.kind));
    expect([...kinds].sort()).toEqual(['card', 'crossfade', 'fade', 'fastForward', 'gameplay']);
    const clipsOf = (kind: string, half?: number) =>
      new Set(
        frames
          .filter((frame) => frame.kind === kind && (half === undefined || frame.half === half))
          .map((frame) => frame.clip),
      );
    expect(clipsOf('fade', 0)).toEqual(new Set(['gameplay-1']));
    expect(clipsOf('fade', 1)).toEqual(new Set(['gameplay-2']));
    expect(clipsOf('crossfade')).toEqual(new Set(['gameplay-3']));
    expect(clipsOf('fastForward')).toEqual(new Set(['gameplay-4']));
    expect(clipsOf('card')).toEqual(new Set(['gameplay-5']));
  });

  it('shows an element spanned to the whole of every clip in every frame, as without spans', () => {
    const whole = gameplaySpans({
      clips: timeline.clips,
      spans: ids.map((clipId) => ({ elementId: 'pp', clipId, start: null, end: null })),
    }).get('pp')!;
    // Some frames show the play outside their clip (a fade runs on, a crossfade starts early).
    const outside = frames.filter((frame) => {
      const clip = timeline.clips.find((entry) => entry.id === frame.clip)!;
      return clip.kind === 'gameplay' && (frame.time < clip.start! || frame.time >= clip.end!);
    });
    expect(outside.length).toBeGreaterThan(0);
    for (const frame of frames) expect(spanShows(whole, frame.time, frame.clip)).toBe(true);
  });

  it('shows an element spanned to one clip in that clip’s frames only', () => {
    const only = gameplaySpans({
      clips: timeline.clips,
      spans: [{ elementId: 'pp', clipId: 'gameplay-3', start: null, end: null }],
    }).get('pp')!;
    const shown = frames.filter((frame) => spanShows(only, frame.time, frame.clip));
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.every((frame) => frame.clip === 'gameplay-3')).toBe(true);
    expect(frames.filter((frame) => frame.clip === 'gameplay-3')).toEqual(shown);
    // The crossfade into it shows it; the fast-forward out of it (the next clip's) does not.
    expect(shown.some((frame) => frame.kind === 'crossfade')).toBe(true);
    expect(shown.some((frame) => frame.kind === 'fastForward')).toBe(false);
  });
});
