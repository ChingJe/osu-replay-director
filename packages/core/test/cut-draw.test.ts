/** The shapes of a look of cut corners: where the corners are cut and how a chip is put together. */
import { describe, expect, it } from 'vitest';
import {
  cutChip,
  cutEdge,
  cutPlate,
  cutPoints,
  diamondMark,
} from '../src/style-packs/builtin/cut-draw.ts';
import type { StyleNode } from '../src/style-packs/types.ts';

/** The children of a node. */
const kids = (node: StyleNode) => node.children as StyleNode[];

describe('cutPoints', () => {
  it('cuts the top left and bottom right corners by default', () => {
    expect(cutPoints(100, 40, 10)).toEqual([
      [0, 10],
      [10, 0],
      [100, 0],
      [100, 30],
      [90, 40],
      [0, 40],
    ]);
  });

  it('cuts one corner alone', () => {
    expect(cutPoints(100, 40, 10, 'br')).toEqual([
      [0, 0],
      [100, 0],
      [100, 30],
      [90, 40],
      [0, 40],
    ]);
    expect(cutPoints(100, 40, 10, 'tl')).toEqual([
      [0, 10],
      [10, 0],
      [100, 0],
      [100, 40],
      [0, 40],
    ]);
  });

  it('cuts the two corners of one side', () => {
    expect(cutPoints(100, 40, 10, 'tr br')).toEqual([
      [0, 0],
      [90, 0],
      [100, 10],
      [100, 30],
      [90, 40],
      [0, 40],
    ]);
  });

  it('keeps an expression as the size of the plate', () => {
    expect(cutPoints(100, 'var(--h)', 10)[3]).toEqual([100, '(var(--h)) - 10']);
  });
});

describe('cutPlate and cutEdge', () => {
  it('outlines a plate in the look’s outline unless it is told not to', () => {
    const plate = cutPlate('p', { width: 50, height: 20, cut: 6, fill: '#111111' });
    expect(plate.stroke).toMatchObject({ width: 1.5, colour: '#5a48a0' });
    expect(
      cutPlate('q', { width: 50, height: 20, cut: 6, fill: '#111111', line: null }).stroke,
    ).toBe(undefined);
  });

  it('fills the cut corner with a triangle four pixels shorter than the cut', () => {
    expect(cutEdge('e', { cut: 12 }).points).toEqual([
      [0, 0],
      [8, 0],
      [0, 8],
    ]);
  });
});

describe('cutChip', () => {
  const chip = cutChip('c', {
    height: 30,
    cut: 9,
    pad: 12,
    fill: '#222222',
    children: [{ type: 'rect', id: 'x', width: 4, height: 4 }],
  });

  it('is a cap, a hugging body and a cap that overlap by a pixel', () => {
    expect(chip.layout).toMatchObject({ direction: 'row', gap: -1 });
    expect(kids(chip).map((child) => child.id)).toEqual(['c-left', 'c-body', 'c-right']);
  });

  it('turns the left cap half a circle for the right one, so that both are one picture', () => {
    const [left, , right] = kids(chip) as [StyleNode, StyleNode, StyleNode];
    expect(right).toMatchObject({ points: left.points, rotate: 180, origin: ['50%', '50%'] });
    // Turned about its centre, the cut that is at the top left is at the bottom right.
    const [width, height, cut] = [9, 30, 9];
    const turned = (left.points as number[][]).map(([x, y]) => [width - x!, height - y!]);
    expect(turned).toContainEqual([cut, height - cut]);
    expect(turned).toContainEqual([0, height]);
  });

  it('pads the body by what the caps leave of the padding, plus the overlap', () => {
    expect(kids(chip)[1]!.padding).toEqual([0, 4, 0, 4]);
  });

  it('gives the body the height of the plate and puts its children after the strut', () => {
    const body = kids(kids(chip)[1]!);
    expect(body.map((child) => child.id)).toEqual(['c-fill', 'c-rule', 'x']);
    expect(body[1]).toMatchObject({ width: 0, height: 30 });
  });
});

describe('diamondMark', () => {
  it('is a diamond of the side given with a smaller one drawn as a ring', () => {
    const [mark, ring] = diamondMark('d', { side: 20, fill: '#fff', ring: '#000' });
    expect(mark!.points).toEqual([
      [10, 0],
      [20, 10],
      [10, 20],
      [0, 10],
    ]);
    expect(ring!.id).toBe('d-ring');
  });
});
