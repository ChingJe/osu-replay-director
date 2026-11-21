/**
 * The judgement bar of the card scenes: where each piece of it starts and how wide it is, at any
 * point of its fill. Each piece is written in closed form from whole numbers (the counts before
 * it, the pieces before it) so that a scene pack can draw the same bar with the same floats; this
 * pins that form against the running sum of widths it replaced.
 */
import { CLASSIC_THEME } from '@ord/core';
import type { SceneData, SceneElement } from '@ord/core';
import { Graphics } from 'pixi.js';
import type { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import { sampleSceneData } from '../../../test-support/scene-data.ts';
import { createElementView } from '../src/scenes/scene-elements.ts';
import { barFill, scenePalette } from '../src/scenes/scene-style.ts';

fakeTextMeasuring();

const SIZE = { x: 0, y: 0, width: 640, height: 120 };
const ELEMENT = {
  id: 'judgements',
  type: 'judgementCounts',
  rect: SIZE,
  style: { size: 22, weight: 500, colour: 'text', align: 'left' },
  motion: { delayMs: 0, durationMs: 480, offsetX: 0, offsetY: 0, scale: 1 },
} as unknown as SceneElement;

type Counts = SceneData['play']['counts'];

/** The pieces the bar draws at `elapsed`: where each starts and how wide it is. */
function pieces(counts: Counts, elapsed: number): { x: number; width: number }[] {
  const data = sampleSceneData({ online: false, failed: false });
  const view = createElementView(ELEMENT, SIZE, {
    data: { ...data, play: { ...data.play, counts } },
    palette: scenePalette(CLASSIC_THEME),
    avatar: null,
  });
  view.update(1, elapsed);
  const bar = (view.display as Container).children[0];
  if (!(bar instanceof Graphics)) throw new Error('the bar is the first child');
  const found: { x: number; width: number }[] = [];
  for (const entry of bar.context.instructions) {
    if (entry.action !== 'fill') continue;
    const path = (entry.data as { path: { instructions: { action: string; data: number[] }[] } })
      .path;
    for (const shape of path.instructions) {
      if (shape.action === 'roundRect') found.push({ x: shape.data[0]!, width: shape.data[2]! });
    }
  }
  // The first piece is the track the pieces sit on.
  return found.slice(1);
}

/** The same bar as the running sum it was first written as. */
function running(counts: Counts, elapsed: number): { x: number; width: number }[] {
  const list = [counts.count300, counts.count100, counts.count50, counts.countMiss];
  const total = list.reduce((sum, count) => sum + count, 0);
  const used = list.filter((count) => count > 0);
  const fill = barFill(elapsed, 50);
  const gap = 3;
  const room = SIZE.width - gap * Math.max(0, used.length - 1);
  let x = 0;
  const found: { x: number; width: number }[] = [];
  for (const count of used) {
    const width = (room * count * fill) / total;
    if (width > 0.5) found.push({ x, width });
    x += width + gap * fill;
  }
  return found;
}

const CASES: Counts[] = [
  { count300: 912, count100: 18, count50: 0, countMiss: 0 },
  { count300: 498, count100: 61, count50: 9, countMiss: 8 },
  { count300: 0, count100: 40, count50: 0, countMiss: 3 },
  { count300: 1, count100: 1, count50: 1, countMiss: 1 },
  { count300: 7, count100: 0, count50: 0, countMiss: 0 },
  { count300: 1203, count100: 3, count50: 1, countMiss: 2 },
];

describe('the judgement bar of the card scenes', () => {
  it('puts each piece where the running sum of widths puts it, at every point of its fill', () => {
    for (const counts of CASES) {
      for (let elapsed = 0; elapsed <= 900; elapsed += 30) {
        const bar = pieces(counts, elapsed);
        const expected = running(counts, elapsed);
        expect(bar).toHaveLength(expected.length);
        bar.forEach((piece, index) => {
          expect(piece.x).toBeCloseTo(expected[index]!.x, 9);
          expect(piece.width).toBeCloseTo(expected[index]!.width, 9);
        });
      }
    }
  });

  it('fills the room in full, a gap between the pieces, when it is done', () => {
    const bar = pieces(CASES[1]!, 5000);
    expect(bar).toHaveLength(4);
    const last = bar[3]!;
    expect(last.x + last.width).toBeCloseTo(SIZE.width, 9);
    for (let i = 1; i < bar.length; i++) {
      expect(bar[i]!.x - (bar[i - 1]!.x + bar[i - 1]!.width)).toBeCloseTo(3, 9);
    }
  });

  it('draws no piece for a judgement with no count, and nothing for no judgements', () => {
    expect(pieces({ count300: 7, count100: 0, count50: 0, countMiss: 0 }, 5000)).toHaveLength(1);
    expect(pieces({ count300: 0, count100: 0, count50: 0, countMiss: 0 }, 5000)).toEqual([]);
  });
});
