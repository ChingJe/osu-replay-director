import { describe, expect, it } from 'vitest';
import { applyStacking } from '../src/objects/stacking.ts';
import type { Stackable } from '../src/objects/stacking.ts';
import type { Vec2 } from '../src/types.ts';

// AR 9 -> preempt 600 ms; leniency 0.5 -> objects up to 300 ms apart stack.
const PREEMPT = 600;
const LENIENCY = 0.5;

function circle(time: number, x: number, y: number): Stackable {
  const position = { x, y };
  return {
    kind: 'circle',
    time,
    endTime: time,
    position,
    endPosition: position,
    pathEndPosition: position,
    stackHeight: 0,
  };
}

function slider(time: number, endTime: number, start: Vec2, end: Vec2, pathEnd = end): Stackable {
  return {
    kind: 'slider',
    time,
    endTime,
    position: start,
    endPosition: end,
    pathEndPosition: pathEnd,
    stackHeight: 0,
  };
}

function spinner(time: number, endTime: number): Stackable {
  const position = { x: 256, y: 192 };
  return {
    kind: 'spinner',
    time,
    endTime,
    position,
    endPosition: position,
    pathEndPosition: position,
    stackHeight: 0,
  };
}

function heights(objects: Stackable[], version = 14): number[] {
  applyStacking(objects, version, PREEMPT, LENIENCY);
  return objects.map((object) => object.stackHeight);
}

describe('applyStacking (format v6+)', () => {
  it('leaves separate objects alone', () => {
    expect(heights([circle(0, 100, 100), circle(100, 200, 100), circle(200, 300, 100)])).toEqual([
      0, 0, 0,
    ]);
  });

  it('raises earlier circles above the last one of a stack', () => {
    expect(heights([circle(0, 100, 100), circle(100, 100, 100), circle(200, 100, 100)])).toEqual([
      2, 1, 0,
    ]);
  });

  it('stacks only objects closer than 3 px', () => {
    expect(heights([circle(0, 100, 100), circle(100, 102.9, 100)])).toEqual([1, 0]);
    expect(heights([circle(0, 100, 100), circle(100, 103, 100)])).toEqual([0, 0]);
  });

  it('stacks only within preempt x leniency', () => {
    expect(heights([circle(0, 100, 100), circle(300, 100, 100)])).toEqual([1, 0]);
    expect(heights([circle(0, 100, 100), circle(301, 100, 100)])).toEqual([0, 0]);
  });

  it('measures the time gap between neighbours of the stack, not from its last object', () => {
    // 250 ms apart each: the first and last are 500 ms apart but still one stack.
    expect(heights([circle(0, 100, 100), circle(250, 100, 100), circle(500, 100, 100)])).toEqual([
      2, 1, 0,
    ]);
  });

  it('skips over unrelated objects between members of a stack', () => {
    expect(
      heights([
        circle(0, 100, 100),
        circle(50, 300, 300),
        circle(100, 100, 100),
        circle(150, 300, 300),
      ]),
    ).toEqual([1, 1, 0, 0]);
  });

  it('truncates preempt before applying the leniency', () => {
    // Leniency 1: preempt 600.9 -> threshold 600, not 600.9. A slider compares
    // untruncated start times, so a gap of 600.5 ms tells the two apart.
    const build = (): Stackable[] => [
      circle(0, 100, 100),
      slider(600.5, 800, { x: 100, y: 100 }, { x: 200, y: 100 }),
    ];
    const truncated = build();
    applyStacking(truncated, 14, 600.9, 1);
    expect(truncated.map((object) => object.stackHeight)).toEqual([0, 0]);
    // With a preempt that really reaches 601 the same objects stack.
    const longer = build();
    applyStacking(longer, 14, 601, 1);
    expect(longer.map((object) => object.stackHeight)).toEqual([1, 0]);
  });

  it('compares whole milliseconds between a circle and the object before it', () => {
    // 600.9 - 0 truncates to 600, which is not beyond the threshold of 600.
    const objects = [circle(0, 100, 100), circle(600.9, 100, 100)];
    applyStacking(objects, 14, 600, 1);
    expect(objects.map((object) => object.stackHeight)).toEqual([1, 0]);
  });

  it('does not stack with leniency 0 unless times coincide', () => {
    const objects = [circle(0, 100, 100), circle(1, 100, 100)];
    applyStacking(objects, 14, PREEMPT, 0);
    expect(objects.map((object) => object.stackHeight)).toEqual([0, 0]);
  });

  it('moves circles on a slider end down-right instead of raising the slider', () => {
    const objects = [
      slider(0, 200, { x: 100, y: 100 }, { x: 200, y: 100 }),
      circle(300, 200, 100),
      circle(400, 200, 100),
    ];
    // Processing starts from the last circle: it raises the earlier circle to
    // 1, then meets the slider end and pushes both circles down by 2.
    expect(heights(objects)).toEqual([0, -1, -2]);
  });

  it('uses the slider end time for the gap to a following circle', () => {
    const objects = [
      slider(0, 1000, { x: 100, y: 100 }, { x: 200, y: 100 }),
      circle(1250, 200, 100),
    ];
    expect(heights(objects)).toEqual([0, -1]);
    const late = [slider(0, 1000, { x: 100, y: 100 }, { x: 200, y: 100 }), circle(1301, 200, 100)];
    expect(heights(late)).toEqual([0, 0]);
  });

  it('raises a slider whose head sits under a later circle', () => {
    const objects = [slider(0, 100, { x: 100, y: 100 }, { x: 200, y: 100 }), circle(300, 100, 100)];
    expect(heights(objects)).toEqual([1, 0]);
  });

  it('raises objects that end on the head of a later slider', () => {
    // The stack is followed link by link: the circle sits on the head of the
    // first slider, which ends on the head of the second.
    const objects = [
      circle(0, 50, 50),
      slider(100, 200, { x: 50, y: 50 }, { x: 100, y: 100 }),
      slider(300, 500, { x: 100, y: 100 }, { x: 300, y: 100 }),
    ];
    expect(heights(objects)).toEqual([2, 1, 0]);
  });

  it('measures the gap to a later slider from start time to start time', () => {
    const objects = [
      slider(0, 290, { x: 50, y: 50 }, { x: 100, y: 100 }),
      slider(301, 500, { x: 100, y: 100 }, { x: 300, y: 100 }),
    ];
    expect(heights(objects)).toEqual([0, 0]);
  });

  it('ignores spinners', () => {
    const objects = [circle(0, 256, 192), spinner(50, 150), circle(200, 256, 192)];
    expect(heights(objects)).toEqual([1, 0, 0]);
  });

  it('resets heights from a previous run', () => {
    const objects = [circle(0, 100, 100), circle(100, 100, 100)];
    objects[1]!.stackHeight = 7;
    expect(heights(objects)).toEqual([1, 0]);
  });

  it('handles empty and single-object beatmaps', () => {
    expect(heights([])).toEqual([]);
    expect(heights([circle(0, 1, 1)])).toEqual([0]);
  });
});

describe('applyStacking (formats before v6)', () => {
  it('raises earlier circles', () => {
    expect(heights([circle(0, 100, 100), circle(100, 100, 100), circle(200, 100, 100)], 5)).toEqual(
      [2, 1, 0],
    );
  });

  it('respects the time threshold', () => {
    expect(heights([circle(0, 100, 100), circle(301, 100, 100)], 5)).toEqual([0, 0]);
    expect(heights([circle(0, 100, 100), circle(300, 100, 100)], 5)).toEqual([1, 0]);
  });

  it('pushes circles on a slider path end down-right, one more level each', () => {
    const objects = [
      slider(0, 200, { x: 100, y: 100 }, { x: 200, y: 100 }),
      circle(300, 200, 100),
      circle(400, 200, 100),
    ];
    expect(heights(objects, 5)).toEqual([0, -1, -2]);
  });

  it('can give a spinner a height when an object sits on the playfield centre', () => {
    // Bookkeeping only (as in lazer): processBeatmap never moves a spinner.
    const objects = [spinner(0, 100), circle(200, 256, 192)];
    expect(heights(objects, 5)).toEqual([1, 0]);
    expect(heights(objects, 14)).toEqual([0, 0]);
  });

  it('uses the far end of the path even for a slider that returns to its head', () => {
    const start = { x: 100, y: 100 };
    const objects = [slider(0, 200, start, start, { x: 200, y: 100 }), circle(300, 200, 100)];
    expect(heights(objects, 5)).toEqual([0, -1]);
    // The current algorithm looks at where the slider actually ends.
    expect(heights(objects, 14)).toEqual([0, 0]);
  });
});
