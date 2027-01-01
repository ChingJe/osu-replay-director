// Riso's second layer is drawn with `multiply`, which darkens what is under it. For every case of
// the riso look and every moment of it, each frame node with `blend: 'multiply'` is looked up: the
// centre of its box must lie inside the box of a rectangle whose id ends in `-paper` and that has a
// fill, drawn earlier in the tree order. Boxes are the node's x, y, width and height moved and
// scaled through its groups; opacity and clipping are not looked at, and a node under a turned
// node is reported without a lookup. Which plate holds a node is not checked, only that one does.
import { describe, expect, it } from 'vitest';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import { lookCases } from './look-cases.ts';
import { MEASURER } from './style-pack-run-fixtures.ts';

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The paths of the multiplying nodes of `nodes` that the check above does not find on a paper plate,
 * and how many multiplying nodes there are.
 */
export function multiplyOffPaper(nodes: readonly FrameNode[]): {
  readonly off: string[];
  readonly count: number;
} {
  const plates: Box[] = [];
  const off: string[] = [];
  let count = 0;
  /** Where a point of a list of nodes is in the frame: scaled, then moved. */
  interface Place {
    readonly x: number;
    readonly y: number;
    readonly sx: number;
    readonly sy: number;
  }
  const walk = (list: readonly FrameNode[], at: Place, path: string, turned: boolean): void => {
    for (const node of list) {
      const here = turned || node.rotation !== 0;
      const inner: Place = {
        x: at.x + at.sx * (node.x + node.originX * (1 - node.scaleX)),
        y: at.y + at.sy * (node.y + node.originY * (1 - node.scaleY)),
        sx: at.sx * node.scaleX,
        sy: at.sy * node.scaleY,
      };
      const box = {
        x: inner.x,
        y: inner.y,
        width: inner.sx * node.width,
        height: inner.sy * node.height,
      };
      if (node.type === 'rect' && node.id?.endsWith('-paper') === true && node.fill !== null) {
        plates.push(box);
      }
      if (node.blend === 'multiply') {
        count += 1;
        const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        const held = plates.some(
          (plate) =>
            centre.x >= plate.x &&
            centre.x <= plate.x + plate.width &&
            centre.y >= plate.y &&
            centre.y <= plate.y + plate.height,
        );
        if (!held || here) off.push(`${path}/${node.id ?? node.type}`);
      }
      if (node.type === 'group') walk(node.children, inner, `${path}/${node.id ?? ''}`, here);
    }
  };
  walk(nodes, { x: 0, y: 0, sx: 1, sy: 1 }, '', false);
  return { off, count };
}

const frame = (parts: Record<string, unknown>): FrameNode =>
  ({
    id: null,
    x: 0,
    y: 0,
    width: 100,
    height: 50,
    originX: 0,
    originY: 0,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    blend: 'normal',
    ...parts,
  }) as unknown as FrameNode;

describe('the finder of a multiplying node off the paper', () => {
  const plate = frame({ type: 'rect', id: 'plate-paper', fill: { kind: 'colour' } });
  it('passes a multiplying node on a plate and finds one beside it or before it', () => {
    const on = frame({
      type: 'rect',
      id: 'on',
      x: 10,
      y: 10,
      width: 20,
      height: 10,
      blend: 'multiply',
    });
    const beside = frame({ type: 'rect', id: 'beside', x: 300, width: 20, blend: 'multiply' });
    expect(multiplyOffPaper([plate, on])).toEqual({ off: [], count: 1 });
    expect(multiplyOffPaper([plate, beside]).off).toEqual(['/beside']);
    expect(multiplyOffPaper([on, plate]).off).toEqual(['/on']);
  });

  it('looks a node under a scaled group up where it is drawn', () => {
    const on = frame({ type: 'rect', id: 'on', width: 20, height: 10, blend: 'multiply' });
    // Half as large about its corner at x 160: the node is drawn from 160 to 170.
    const group = (x: number): FrameNode =>
      frame({ type: 'group', id: 'row', x, scaleX: 0.5, scaleY: 0.5, children: [on] });
    expect(multiplyOffPaper([plate, group(60)]).off).toEqual([]);
    expect(multiplyOffPaper([plate, group(160)]).off).toEqual(['/row/on']);
  });
});

describe('the multiplying nodes of the riso frames', () => {
  const cases = lookCases().filter((found) => found.look === 'riso');

  it('are all drawn on a plate of paper', () => {
    let count = 0;
    for (const found of cases) {
      for (const moment of found.moments) {
        const result = multiplyOffPaper(found.frame(MEASURER, moment));
        expect(result.off, `${found.pack} ${found.where} ${moment}`).toEqual([]);
        count += result.count;
      }
    }
    // The strain graph's two areas and the grade of the top row are what multiply.
    expect(count).toBeGreaterThan(0);
  });
});
