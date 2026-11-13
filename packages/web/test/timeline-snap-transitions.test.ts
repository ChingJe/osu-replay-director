/** Snapping to the ends of transitions' windows. */
import { describe, expect, it } from 'vitest';
import { snapTargets } from '../src/studio/timeline/snap.ts';
import { windowsOf } from '../src/studio/timeline/transition-view.ts';
import { newTimeline } from './project-fixtures.ts';

const FRAME = 1000 / 60;

describe('snapping to transitions', () => {
  const timeline = newTimeline();
  const cards = timeline.video.find((track) => track.id === 'cards')!;
  const windows = windowsOf(timeline, cards, FRAME);
  const times = (exclude: ReadonlySet<string>): number[] =>
    snapTargets({
      timeline,
      frameMs: FRAME,
      playhead: 123_456,
      markers: [],
      inOut: { in: null, out: null },
      exclude,
    }).map((target) => target.at);

  it('has both ends of every window as targets', () => {
    const at = times(new Set());
    for (const window of windows) {
      expect(at).toContain(window.start);
      expect(at).toContain(window.end);
    }
  });

  it('leaves out the transition being dragged', () => {
    // The first one dips in from the player card's start: its end, 0.5 s in, is no other edge.
    const dip = windows[0]!;
    expect(times(new Set())).toContain(dip.end);
    expect(times(new Set([dip.transition.id]))).not.toContain(dip.end);
  });

  it('leaves out the transitions of clips that move', () => {
    const dip = windows[0]!;
    expect(times(new Set([dip.right!.id]))).not.toContain(dip.end);
  });
});
