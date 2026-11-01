import { describe, expect, it } from 'vitest';
import { gainAt } from '../src/edit/gain-curve.ts';
import { playTimeline, schedule } from './edit-audio-fixtures.ts';
import { scene, videoTrack } from './edit-fixtures.ts';

const FADES = { fadeInMs: 500, fadeOutMs: 1000 };

/** A 4 s video of gameplay, or of a card first and then the gameplay. */
function video(cardFirst: boolean) {
  const value = playTimeline([[1000, 5000]]);
  if (cardFirst) value.video.unshift(videoTrack('c', [scene('card', 0, 1000)]));
  return value;
}

describe('audioSchedule: the whole video fades', () => {
  it('fades the master in and out when the video starts with gameplay', () => {
    const { master, durationMs } = schedule(video(false), FADES);
    expect(durationMs).toBe(4000);
    expect(gainAt(master, 0)).toBe(0);
    expect(gainAt(master, 250)).toBeCloseTo(0.5, 9);
    expect(gainAt(master, 500)).toBe(1);
    expect(gainAt(master, 3000)).toBe(1);
    expect(gainAt(master, 3500)).toBeCloseTo(0.5, 9);
    expect(gainAt(master, 4000)).toBe(0);
  });

  it("defaults to the export's one second in and two seconds out", () => {
    const { master } = schedule(video(false));
    expect(gainAt(master, 500)).toBeCloseTo(0.5, 9);
    expect(gainAt(master, 1000)).toBe(1);
    expect(gainAt(master, 2000)).toBe(1);
    expect(gainAt(master, 3000)).toBeCloseTo(0.5, 9);
  });

  it('does not fade in a video that starts with something other than gameplay', () => {
    const { master } = schedule(video(true), FADES);
    expect(gainAt(master, 0)).toBe(1);
    expect(gainAt(master, 3500)).toBeCloseTo(0.5, 9);
    expect(gainAt(master, 4000)).toBe(0);
  });

  it('puts the fades at both ends of a range, whatever the video starts with', () => {
    for (const cardFirst of [false, true]) {
      const { master, durationMs } = schedule(video(cardFirst), {
        ...FADES,
        range: { start: 1000, end: 3000 },
      });
      expect(durationMs).toBe(2000);
      expect(gainAt(master, 0)).toBe(0);
      expect(gainAt(master, 500)).toBe(1);
      expect(gainAt(master, 1000)).toBe(1);
      expect(gainAt(master, 1500)).toBeCloseTo(0.5, 9);
      expect(gainAt(master, 2000)).toBe(0);
    }
  });

  it('does not fade in a range from 0 of a video that starts with something other than gameplay', () => {
    const { master } = schedule(video(true), { ...FADES, range: { start: 0, end: 2000 } });
    expect(gainAt(master, 0)).toBe(1);
    expect(gainAt(master, 2000)).toBe(0);
  });

  it('takes the lower of overlapping fades', () => {
    const { master } = schedule(video(false), { fadeInMs: 3000, fadeOutMs: 3000 });
    // Rising over 0–3000 and falling over 1000–4000: both are 2/3 at 2000.
    expect(gainAt(master, 2000)).toBeCloseTo(2 / 3, 9);
    expect(gainAt(master, 0)).toBe(0);
    expect(gainAt(master, 4000)).toBe(0);
  });
});
