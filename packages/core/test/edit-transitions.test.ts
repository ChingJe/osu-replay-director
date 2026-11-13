import { describe, expect, it } from 'vitest';
import { checkEditTimeline } from '../src/edit/check-edit-timeline.ts';
import type { EditTimeline, VideoTrack } from '../src/edit/edit-timeline.ts';
import { trackTransitions } from '../src/edit/transition-windows.ts';
import { firstProblem } from '../src/field-checks.ts';
import {
  layoutWithMedia,
  gameplay,
  scene,
  timeline,
  transition,
  videoTrack,
} from './edit-fixtures.ts';

const FRAME = 1000 / 60;
const EXTENT = { start: 1000, end: 61_000 };

function windows(track: VideoTrack) {
  return trackTransitions(track, 1, FRAME, EXTENT);
}

/** Two touching plays a [0, 10 s) and b [10 s, 20 s), both from the middle of the replay. */
function twoPlays(transitions: VideoTrack['transitions']): VideoTrack {
  return videoTrack(
    't',
    [gameplay('a', 0, 10_000, 20_000), gameplay('b', 10_000, 30_000, 40_000)],
    { transitions },
  );
}

describe('the windows of transitions', () => {
  it('lies after the start of a clip and before its end', () => {
    const track = twoPlays([]);
    track.clips = [gameplay('a', 1000, 10_000, 20_000)];
    track.transitions = [
      transition('x', 'crossDissolve', 800, { edge: 'start', clip: 'a' }),
      transition('y', 'dipToBlack', 500, { edge: 'end', clip: 'a' }),
    ];
    const [start, end] = windows(track);
    expect([start!.start, start!.end, start!.plays, start!.shortened]).toEqual([
      1000,
      1800,
      true,
      false,
    ]);
    expect([end!.start, end!.end]).toEqual([10_500, 11_000]);
    expect(start!.held).toEqual({ left: 0, right: 0 });
  });

  it('places a join by its alignment', () => {
    const at = (align: 'end' | 'center' | 'start') =>
      windows(
        twoPlays([
          transition('x', 'crossDissolve', 1000, { edge: 'join', left: 'a', right: 'b', align }),
        ]),
      )[0]!;
    expect([at('end').start, at('end').end]).toEqual([9000, 10_000]);
    expect([at('center').start, at('center').end]).toEqual([9500, 10_500]);
    expect([at('start').start, at('start').end]).toEqual([10_000, 11_000]);
    expect(at('center').cut).toBe(10_000);
  });

  it('shortens the later of two transitions that do not fit one clip, keeping the alignment', () => {
    const track = videoTrack('t', [gameplay('a', 0, 10_000, 11_000)], {
      transitions: [
        transition('x', 'crossDissolve', 800, { edge: 'start', clip: 'a' }),
        transition('y', 'crossDissolve', 800, { edge: 'end', clip: 'a' }),
      ],
    });
    const [first, second] = windows(track);
    expect(first!.shortened).toBe(false);
    expect(second!.shortened).toBe(true);
    expect(second!.end - second!.start).toBeCloseTo(200);
    expect(second!.end).toBe(1000);
  });

  it('shortens a centred join to what the shorter clip holds, on both sides', () => {
    const track = videoTrack(
      't',
      [gameplay('a', 0, 10_000, 10_600), gameplay('b', 600, 30_000, 40_000)],
      {
        transitions: [
          transition('x', 'dipToBlack', 1000, {
            edge: 'join',
            left: 'a',
            right: 'b',
            align: 'center',
          }),
        ],
      },
    );
    const [window] = windows(track);
    expect(window!.end - window!.start).toBeCloseTo(1000);
    expect(window!.shortened).toBe(false);
    track.transitions[0]!.durationMs = 2000;
    const [wide] = windows(track);
    expect(wide!.end - wide!.start).toBeCloseTo(1200);
    expect(wide!.shortened).toBe(true);
    expect(wide!.start).toBeCloseTo(0);
  });

  it('does not play a transition under two frames, or one on a disabled clip', () => {
    const tiny = videoTrack('t', [gameplay('a', 0, 10_000, 10_030)], {
      transitions: [transition('x', 'crossDissolve', 500, { edge: 'end', clip: 'a' })],
    });
    expect(windows(tiny)[0]!.plays).toBe(false);
    const off = twoPlays([
      transition('x', 'crossDissolve', 500, {
        edge: 'join',
        left: 'a',
        right: 'b',
        align: 'center',
      }),
    ]);
    off.clips[1]!.disabled = true;
    expect(windows(off)[0]!.plays).toBe(false);
  });

  it('holds a frame where the replay has nothing left', () => {
    // a ends at the end of the replay; b is a card with no time before its start.
    const track = videoTrack('t', [gameplay('a', 0, 51_000, 61_000), scene('c', 10_000, 5000)], {
      transitions: [
        transition('x', 'crossDissolve', 1000, {
          edge: 'join',
          left: 'a',
          right: 'c',
          align: 'center',
        }),
      ],
    });
    expect(windows(track)[0]!.held).toEqual({ left: 500, right: 500 });
    // Start at the cut: nothing is needed after the cut on the right, the left is held for all of it.
    track.transitions[0]!.at = { edge: 'join', left: 'a', right: 'c', align: 'start' };
    expect(windows(track)[0]!.held).toEqual({ left: 1000, right: 0 });
    // A card trimmed at its start has its entrance to show before it.
    track.clips[1] = scene('c', 10_000, 5000, { inPoint: 300 });
    track.transitions[0]!.at = { edge: 'join', left: 'a', right: 'c', align: 'end' };
    expect(windows(track)[0]!.held.right).toBe(700);
  });

  it('leaves out a transition whose clip is not on the track', () => {
    const track = twoPlays([transition('x', 'crossDissolve', 500, { edge: 'end', clip: 'gone' })]);
    expect(windows(track)).toEqual([]);
  });
});

describe('the check of transitions', () => {
  const context = { layout: layoutWithMedia(), assets: [] };
  function problem(change: (track: VideoTrack) => void): string | null {
    const track = twoPlays([
      transition('x', 'crossDissolve', 1000, {
        edge: 'join',
        left: 'a',
        right: 'b',
        align: 'center',
      }),
    ]);
    track.clips.push(gameplay('c', 30_000, 40_000, 50_000));
    track.transitions.push(transition('y', 'dipToBlack', 500, { edge: 'end', clip: 'c' }));
    change(track);
    const line: EditTimeline = timeline({ video: [track] });
    return firstProblem(() => checkEditTimeline(line, 'timeline', context));
  }

  it('accepts transitions that fit the track', () => {
    expect(problem(() => {})).toBeNull();
  });

  it('refuses a join of clips that do not touch, or are not neighbours', () => {
    expect(problem((t) => (t.clips[1]!.start = 11_000))).toMatch(/join of two clips that touch/);
    expect(
      problem(
        (t) => (t.transitions[0]!.at = { edge: 'join', left: 'b', right: 'a', align: 'end' }),
      ),
    ).toMatch(/join of two clips/);
  });

  it('refuses a start or an end where another clip touches (that is a join)', () => {
    expect(problem((t) => (t.transitions[0]!.at = { edge: 'end', clip: 'a' }))).toMatch(
      /that is a join/,
    );
    expect(problem((t) => (t.transitions[0]!.at = { edge: 'start', clip: 'b' }))).toMatch(
      /that is a join/,
    );
  });

  it('refuses two transitions on one edge, and a transition out of order', () => {
    expect(
      problem((t) =>
        t.transitions.splice(1, 0, transition('z', 'dipToBlack', 500, { edge: 'end', clip: 'a' })),
      ),
    ).not.toBeNull();
    expect(
      problem((t) =>
        t.transitions.push(transition('z', 'dipToBlack', 500, { edge: 'end', clip: 'c' })),
      ),
    ).toMatch(/no other transition/);
    expect(problem((t) => t.transitions.reverse())).toMatch(/in the order of the clips/);
  });

  it('refuses a clip of another track, a repeated id and a length out of range', () => {
    expect(problem((t) => (t.transitions[1]!.at = { edge: 'end', clip: 'nope' }))).toMatch(
      /a clip of this track/,
    );
    expect(problem((t) => (t.transitions[1]!.id = 'x'))).toMatch(/an id no other/);
    expect(problem((t) => (t.transitions[1]!.durationMs = 100))).toMatch(/200 to 3000/);
    expect(problem((t) => (t.transitions[1]!.durationMs = 3001))).toMatch(/200 to 3000/);
    expect(problem((t) => ((t.transitions[1]! as { kind: string }).kind = 'fade'))).toMatch(
      /one of/,
    );
  });
});
