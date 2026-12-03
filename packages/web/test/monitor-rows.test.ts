/** The row of a leaderboard a point on the monitor is on, from the rows its clip draws now. */
import { afterEach, describe, expect, it } from 'vitest';
import { CLASSIC_THEME } from '@ord/core';
import type { ElementClip } from '@ord/core/edit';
import { lookKey } from '@ord/core/edit';
import { registerRowSites } from '../src/render/pack/board-row-sites.ts';
import { rowPickAt } from '../src/studio/monitor/monitor-rows.ts';
import type { PickTarget } from '../src/studio/monitor/monitor-pick.ts';

const clip = (type: ElementClip['type']): ElementClip =>
  ({
    id: 'b',
    kind: 'element',
    type,
    styleId: 'builtin:x',
    options: {},
    theme: CLASSIC_THEME,
  }) as unknown as ElementClip;

/** A layer of a 200 x 100 box at (100, 50), drawn at twice its size from the origin... plus (10, 20). */
const target = {
  box: { x: 100, y: 50, width: 200, height: 100 },
  map: { a: 2, b: 0, c: 0, d: 2, tx: 10, ty: 20 },
  inverse: { a: 0.5, b: 0, c: 0, d: 0.5, tx: -5, ty: -10 },
} as unknown as PickTarget;

/** The place on the monitor of the point (`fx`, `fy`) of the layer's box. */
const monitor = (fx: number, fy: number) => ({
  x: (100 + fx * 200) * 2 + 10,
  y: (50 + fy * 100) * 2 + 20,
});

const stops: (() => void)[] = [];
afterEach(() => {
  while (stops.length > 0) stops.pop()!();
});

describe('the row under a point of a leaderboard', () => {
  const sites = [
    { id: 's:3', x: 0, y: 0.5, w: 1, h: 0.2 },
    { id: 's:1', x: 0, y: 0.1, w: 1, h: 0.2 },
    { id: 's:2', x: 0, y: 0.3, w: 1, h: 0.2 },
  ] as const;

  it('is the one drawn there, with the rows in the order they are drawn top to bottom', () => {
    const board = clip('leaderboard');
    stops.push(registerRowSites(lookKey(board), () => sites));
    const { x, y } = monitor(0.5, 0.35);
    expect(rowPickAt(board, target, { x, y })).toEqual({
      id: 's:2',
      order: ['s:1', 's:2', 's:3'],
    });
  });

  it('is none between rows, outside the box or when the clip draws none', () => {
    const board = clip('leaderboard');
    expect(rowPickAt(board, target, monitor(0.5, 0.35))).toBeNull();
    stops.push(registerRowSites(lookKey(board), () => sites));
    expect(rowPickAt(board, target, monitor(0.5, 0.05))).toBeNull();
    expect(rowPickAt(board, target, monitor(1.5, 0.35))).toBeNull();
    expect(rowPickAt(undefined, target, monitor(0.5, 0.35))).toBeNull();
  });

  it('is none for a clip that is not a leaderboard', () => {
    const text = clip('text');
    stops.push(registerRowSites(lookKey(text), () => sites));
    expect(rowPickAt(text, target, monitor(0.5, 0.35))).toBeNull();
  });

  it('is the smaller row where two overlap, and is found for a layer with no inverse', () => {
    const board = clip('leaderboard');
    stops.push(
      registerRowSites(lookKey(board), () => [
        { id: 's:1', x: 0, y: 0, w: 1, h: 1 },
        { id: 's:2', x: 0.4, y: 0.4, w: 0.2, h: 0.2 },
      ]),
    );
    expect(rowPickAt(board, target, monitor(0.5, 0.5))!.id).toBe('s:2');
    expect(
      rowPickAt(board, { ...target, inverse: null } as PickTarget, monitor(0.5, 0.5)),
    ).toBeNull();
  });
});
