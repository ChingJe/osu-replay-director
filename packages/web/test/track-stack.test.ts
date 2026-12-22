import { Container, Graphics } from 'pixi.js';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { TrackStack } from '../src/render/track-stack.ts';

const FRAME = { width: 1920, height: 1080 };

beforeAll(() => {
  // PixiJS asks a canvas for a WebGL context the first time a filter is made.
  const gl = { getShaderPrecisionFormat: () => ({ precision: 23 }), getExtension: () => null };
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => gl }) });
});
afterAll(() => vi.unstubAllGlobals());

const filteredIn = (node: Container): Container[] => [
  ...((node.filters ?? []).length > 0 ? [node] : []),
  ...node.children.flatMap((child) => filteredIn(child as Container)),
];

it('mixes a dissolve over the whole frame: what is blurred spreads past its own bounds', () => {
  const stack = new TrackStack(FRAME);
  const small = new Graphics().rect(480, 270, 960, 540).fill(0xffffff);
  stack.add(small, 0);
  stack.dissolve(small, { track: 0, to: false, share: 0.5 });
  const filtered = filteredIn(stack.over);
  expect(filtered).toHaveLength(3);
  for (const { filterArea } of filtered) expect(filterArea).toMatchObject({ x: 0, y: 0, ...FRAME });
  stack.destroy();
});

it('forgets a part that was destroyed', () => {
  const stack = new TrackStack(FRAME);
  const { sides } = stack as unknown as { sides: ReadonlyMap<Container, unknown> };
  const kept = new Container();
  stack.add(kept, 0);
  for (let edit = 0; edit < 3; edit++) {
    const part = new Container();
    stack.add(part, 1);
    stack.add(part, 2);
    part.destroy();
  }
  expect([...sides.keys()]).toEqual([kept]);
  stack.destroy();
});
