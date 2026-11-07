import { describe, expect, it } from 'vitest';
import { leadEdge, tailEdge } from '../src/edit/audio-edges.ts';
import type { Edge } from '../src/edit/audio-edges.ts';
import { gainAt } from '../src/edit/gain-curve.ts';
import type { EffectiveTransition } from '../src/edit/transition.ts';

/** A crossfade at a join with a card (or between plays) centred on `cut`, `duration` long. */
function crossfade(
  join: EffectiveTransition['join'],
  cut: number,
  duration: number,
  extra: Partial<EffectiveTransition> = {},
): EffectiveTransition {
  return {
    left: 'l',
    right: 'r',
    join,
    cut,
    kind: 'crossfade',
    align: 'center',
    duration,
    start: cut - duration / 2,
    end: cut + duration / 2,
    requested: duration,
    shortened: false,
    speed: null,
    fadeGameplaySound: false,
    hold: { left: 0, right: 0 },
    ...extra,
  };
}

const gain = (edge: Edge, t: number): number =>
  edge.curves.reduce((product, curve) => product * gainAt(curve, t), 1);

const CARD_RIGHT = { kind: 'card', card: 'right' } as const;
const CARD_LEFT = { kind: 'card', card: 'left' } as const;

describe('the sound borrowed across a join', () => {
  it('stops at the start of the sound there is before a play joined to a card', () => {
    // The picture borrows 500 ms before its start; the sound has only 200 ms.
    const join = crossfade(CARD_LEFT, 5000, 1000);
    const edge = leadEdge(5000, 10_000, join, 200);
    expect(edge.at).toBe(4800);
    expect(gain(edge, 4799)).toBe(0);
  });

  it('stops at the end of the sound there is after a play joined to a card', () => {
    const join = crossfade(CARD_RIGHT, 15_000, 1000);
    const edge = tailEdge(15_000, 10_000, join, 150);
    expect(edge.at).toBe(15_150);
  });

  it('borrows no more than the picture does when the sound reaches further', () => {
    expect(leadEdge(5000, 10_000, crossfade(CARD_LEFT, 5000, 1000), 9000).at).toBe(4500);
    expect(tailEdge(15_000, 10_000, crossfade(CARD_RIGHT, 15_000, 1000), 9000).at).toBe(15_500);
  });

  it('stops at the sound there is across a crossfade between two plays too', () => {
    const lead = leadEdge(5000, 10_000, crossfade({ kind: 'play' }, 5000, 1000), 100);
    expect(lead.at).toBe(4900);
    // Cut short where the sound ends, it rises over a few ms rather than starting with a click.
    expect(gain(lead, 4900)).toBe(0);
    expect(gain(lead, 4905)).toBeGreaterThan(0);
    expect(gain(lead, 4905)).toBeLessThan(gain(lead, 4925));
    const tail = tailEdge(15_000, 10_000, crossfade({ kind: 'play' }, 15_000, 1000), 100);
    expect(tail.at).toBe(15_100);
  });
});

describe('the fades of a sound at a join with a card', () => {
  // The sound lies 100 ms later than the picture it follows: the fades keep to the picture's window.
  it('rises over the window of the picture, from the cut, not from where the sound starts', () => {
    const join = crossfade(CARD_LEFT, 5000, 800, {
      align: 'card',
      start: 4200,
      end: 5000,
      fadeGameplaySound: true,
    });
    const edge = leadEdge(5100, 10_000, join, 0);
    // The rise spans the 800 ms from the cut (5000-5800), though the sound begins at 5100.
    expect(gain(edge, 5000)).toBe(0);
    expect(gain(edge, 5400)).toBeCloseTo(0.5, 2);
    expect(gain(edge, 5800)).toBeCloseTo(1, 2);
  });

  it('falls over the window of the picture, ending at the cut', () => {
    const join = crossfade(CARD_RIGHT, 15_000, 800, {
      align: 'card',
      start: 15_000,
      end: 15_800,
      fadeGameplaySound: true,
    });
    const edge = tailEdge(14_900, 10_000, join, 0);
    expect(gain(edge, 14_200)).toBeCloseTo(1, 2);
    expect(gain(edge, 14_600)).toBeCloseTo(0.5, 2);
    expect(gain(edge, 15_000)).toBe(0);
  });

  it('keeps to the cut for a fade through black as well', () => {
    const lead = leadEdge(
      5100,
      10_000,
      crossfade(CARD_LEFT, 5000, 800, {
        kind: 'fade',
        align: 'card',
        start: 4200,
        end: 5000,
        fadeGameplaySound: true,
      }),
      0,
    );
    expect(gain(lead, 5200)).toBeCloseTo(0.5, 2);
    expect(gain(lead, 5400)).toBeCloseTo(1, 2);
    const tail = tailEdge(
      14_900,
      10_000,
      crossfade(CARD_RIGHT, 15_000, 800, {
        kind: 'fade',
        align: 'card',
        start: 15_000,
        end: 15_800,
        fadeGameplaySound: true,
      }),
      0,
    );
    expect(gain(tail, 14_600)).toBeCloseTo(1, 2);
    expect(gain(tail, 14_800)).toBeCloseTo(0.5, 2);
    expect(gain(tail, 15_000)).toBe(0);
  });
});
