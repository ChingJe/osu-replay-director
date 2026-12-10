import { describe, expect, it } from 'vitest';
import { failTailEdge, leadEdge, tailEdge } from '../src/edit/audio-edges.ts';
import type { Edge } from '../src/edit/audio-edges.ts';
import { gainAt } from '../src/edit/gain-curve.ts';

const gain = (edge: Edge, t: number): number =>
  edge.curves.reduce((product, curve) => product * gainAt(curve, t), 1);

describe('a sound with no neighbour', () => {
  it('fades in and out over 20 ms at its ends', () => {
    const lead = leadEdge(5000, 10_000, 'none', 9000);
    expect(lead.at).toBe(5000);
    expect(gain(lead, 5000)).toBe(0);
    expect(gain(lead, 5010)).toBeCloseTo(0.5, 9);
    expect(gain(lead, 5020)).toBe(1);
    const tail = tailEdge(15_000, 10_000, 'none', 9000);
    expect(tail.at).toBe(15_000);
    expect(gain(tail, 14_980)).toBe(1);
    expect(gain(tail, 14_990)).toBeCloseTo(0.5, 9);
    expect(gain(tail, 15_000)).toBe(0);
  });

  it('keeps the two fades of a sound shorter than 40 ms from passing each other', () => {
    expect(gain(leadEdge(0, 30, 'none', 0), 15)).toBe(1);
    expect(gain(tailEdge(30, 30, 'none', 0), 15)).toBe(1);
  });
});

describe('a sound that continues into the next stretch of its source', () => {
  it('has no fade at the join', () => {
    expect(leadEdge(5000, 10_000, 'continuous', 0)).toEqual({ at: 5000, curves: [] });
    expect(tailEdge(15_000, 10_000, 'continuous', 0)).toEqual({ at: 15_000, curves: [] });
  });
});

describe('a sound crossed over with another stretch of the play', () => {
  it('borrows 20 ms from the other side of the cut in equal power', () => {
    const lead = leadEdge(5000, 10_000, 'cut', 9000);
    expect(lead.at).toBe(4980);
    expect(gain(lead, 4980)).toBeCloseTo(0, 6);
    expect(gain(lead, 5000)).toBeCloseTo(Math.SQRT1_2, 9);
    expect(gain(lead, 5020)).toBeCloseTo(1, 9);
    const tail = tailEdge(15_000, 10_000, 'cut', 9000);
    expect(tail.at).toBe(15_020);
    expect(gain(tail, 14_980)).toBeCloseTo(1, 9);
    expect(gain(tail, 15_000)).toBeCloseTo(Math.SQRT1_2, 9);
    expect(gain(tail, 15_020)).toBeCloseTo(0, 6);
  });

  it('stops at the start of the sound there is before the clip', () => {
    const edge = leadEdge(5000, 10_000, 'cut', 5);
    expect(edge.at).toBe(4995);
    expect(gain(edge, 4995)).toBe(0);
    // Cut short where the sound begins, it rises over a few ms rather than starting with a click.
    expect(gain(edge, 4999)).toBeLessThan(gain(edge, 5000));
  });

  it('stops at the end of the sound there is after the clip', () => {
    const edge = tailEdge(15_000, 10_000, 'cut', 8);
    expect(edge.at).toBe(15_008);
    expect(gain(edge, 15_008)).toBe(0);
  });

  it('borrows nothing where the play has nothing before or after', () => {
    expect(leadEdge(5000, 10_000, 'cut', 0).at).toBe(5000);
    expect(tailEdge(15_000, 10_000, 'cut', 0).at).toBe(15_000);
  });
});

describe('a sound that flows into the failure effect', () => {
  it('goes straight on for a freeze', () => {
    expect(failTailEdge(5000, 'freeze', 40)).toEqual({ at: 5000, curves: [] });
  });

  it('plays on 40 ms into a classic failure, falling linearly', () => {
    const edge = failTailEdge(5000, 'classic', 40);
    expect(edge.at).toBe(5040);
    expect(gain(edge, 5000)).toBe(1);
    expect(gain(edge, 5020)).toBeCloseTo(0.5, 9);
    expect(gain(edge, 5040)).toBe(0);
  });
});

describe('the gain at a time that is not a number', () => {
  it('is NaN between two points, not an error', () => {
    expect(
      gainAt(
        [
          { at: 0, gain: 0 },
          { at: 10, gain: 1 },
        ],
        Number.NaN,
      ),
    ).toBeNaN();
  });
});
