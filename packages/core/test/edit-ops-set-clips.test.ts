import { describe, expect, it } from 'vitest';
import type { BackgroundClip, EditTimeline } from '../src/edit/edit-timeline.ts';
import { storyboardClip } from '../src/edit/media-clips.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { background, timeline, videoTrack } from './edit-fixtures.ts';
import { clipOf, ok, refused } from './edit-ops-fixtures.ts';

/** Three background clips that differ, a storyboard clip, and one more on a locked track. */
const base = (): EditTimeline =>
  timeline({
    video: [
      videoTrack('background', [
        background('a', 0, 1000, { dim: 0.2, blur: 4 }),
        background('b', 1000, 1000, { dim: 0.6, follow: 0.05 }),
        background('c', 2000, 1000, { dim: 0.9, blur: 8, follow: 0.02 }),
      ]),
      videoTrack('story', [{ id: 's', ...storyboardClip(0, 1000, 0, 0.3) }]),
      videoTrack('locked', [background('l', 0, 1000)], { locked: true }),
    ],
  });

const setClips = (
  clips: string[],
  patch: Extract<TimelineEdit, { op: 'setClips' }>['patch'],
): TimelineEdit => ({ op: 'setClips', clips, patch });

const of = (value: EditTimeline, id: string) => clipOf(value, id) as BackgroundClip;

describe('setClips', () => {
  it('gives the clips named one value and leaves the clip not named alone', () => {
    const result = ok(base(), setClips(['a', 'b'], { dim: 0.4 }));
    expect([of(result.timeline, 'a').dim, of(result.timeline, 'b').dim]).toEqual([0.4, 0.4]);
    expect(of(result.timeline, 'c').dim).toBe(0.9);
    // Each keeps what the edit did not name.
    expect([of(result.timeline, 'a').blur, of(result.timeline, 'b').follow]).toEqual([4, 0.05]);
    expect(result.label).toBe('Set dimming of 2 clips');
    // The selection stays as it is.
    expect(result.select).toBeUndefined();
  });

  it('sets blur and following of several backgrounds, and drops a following of zero', () => {
    const blurred = ok(base(), setClips(['a', 'c'], { blur: 12 })).timeline;
    expect([of(blurred, 'a').blur, of(blurred, 'b').blur, of(blurred, 'c').blur]).toEqual([
      12, 0, 12,
    ]);
    const still = ok(base(), setClips(['b', 'c'], { follow: 0 })).timeline;
    expect(of(still, 'b')).not.toHaveProperty('follow');
    expect(of(still, 'c')).not.toHaveProperty('follow');
  });

  it('dims background and storyboard clips together', () => {
    const result = ok(base(), setClips(['a', 's'], { dim: 0.5 }));
    expect([of(result.timeline, 'a').dim, of(result.timeline, 's').dim]).toEqual([0.5, 0.5]);
  });

  it('refuses the whole edit for a clip without the value, on a locked track or out of range', () => {
    expect(refused(base(), setClips(['a', 's'], { blur: 3 }))).toContain('has no blur');
    expect(refused(base(), setClips(['a', 'l'], { dim: 0.1 }))).toContain('is locked');
    expect(refused(base(), setClips(['a', 'b'], { dim: 2 }))).toContain('dimming');
    expect(refused(base(), setClips([], { dim: 0.1 }))).toContain('Select a clip');
  });
});
