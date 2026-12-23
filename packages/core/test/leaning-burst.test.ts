import { expect, it } from 'vitest';
import { TIME } from '../src/style-folders/hud-states.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { PolygonFrame } from '../src/style-packs/run/frame-types.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import { byId } from './card-fixtures.ts';
import { frameIn } from './set-pack-states.ts';

const MANIFEST = BUILTIN_PACKS.find(
  ({ manifest }) => manifest.id === 'builtin:combo.arcade-vertical',
)!.manifest;

it('the red frame of a broken combo stays on the leaning plate of the vertical Arcade', () => {
  const at = (since: number) => {
    const frame = frameIn(
      MANIFEST,
      { name: 'break', events: { 'combo.break': [{ time: TIME - since, data: { lost: 412 } }] } },
      BUILTIN_THEMES.arcade,
    );
    return [byId(frame, 'plate')!.node, byId(frame, 'burst')!.node] as PolygonFrame[];
  };
  const corners = ({ points }: PolygonFrame) =>
    [0, 2, 4, 6].map((index) => [points[index]!, points[index + 1]!] as const);
  const scales: number[] = [];
  for (const since of [0, 100, 200, 400]) {
    const [plate, burst] = at(since) as [PolygonFrame, PolygonFrame];
    const { originX, originY, scaleX } = burst;
    scales.push(scaleX);
    const [[lean], [width], , [, height]] = corners(plate) as [
      readonly [number, number],
      readonly [number, number],
      unknown,
      readonly [number, number],
    ];
    const line = (burst.stroke!.width / 2) * scaleX;
    const across = line * Math.hypot(1, lean / height);
    for (const [x, y] of corners(burst)) {
      const [atX, atY] = [originX + (x - originX) * scaleX, originY + (y - originY) * scaleX];
      expect(atY).toBeGreaterThan(line - 0.01);
      expect(atY).toBeLessThan(height - line + 0.01);
      expect(atX).toBeGreaterThan(lean * (1 - atY / height) + across - 0.01);
      expect(atX).toBeLessThan(width - (lean * atY) / height - across + 0.01);
    }
  }
  expect(scales).toEqual(scales.toSorted((a, b) => a - b));
  expect(scales.at(-1)).toBeGreaterThan(scales[0]!);
});
