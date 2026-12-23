import { expect, it } from 'vitest';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { TIME } from '../src/style-folders/hud-states.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import { colourAt, paintedOf } from './painted-frame.ts';
import type { Rgb } from './painted-frame.ts';
import { frameIn } from './set-pack-states.ts';
import { VERTICAL_LOOKS } from './vertical-fixtures.ts';

const POSITION = 0.5;
const WHITE: Rgb = [255, 255, 255];

/** How light the graph is left and right of the position, 0 to 255, a little off the position. */
function sides(look: (typeof VERTICAL_LOOKS)[number], params: Record<string, boolean>) {
  const { manifest } = BUILTIN_PACKS.find(
    (pack) => pack.manifest.id === `builtin:strainGraph.${look}`,
  )!;
  const shapes = paintedOf(
    frameIn(
      manifest,
      { name: 'dim', params, values: { 'strains.position': POSITION } },
      BUILTIN_THEMES[look],
      TIME,
    ),
  );
  const { width, height } = manifest.box;
  const mean = (from: number, to: number): number => {
    let sum = 0;
    const steps = 24;
    for (let x = 0; x < steps; x++) {
      for (let y = 0; y < steps; y++) {
        const at = [
          from + ((to - from) * (x + 0.5)) / steps,
          ((y + 0.5) / steps) * height,
        ] as const;
        sum += colourAt(shapes, WHITE, at).reduce((total, channel) => total + channel, 0) / 3;
      }
    }
    return sum / steps ** 2;
  };
  return {
    played: mean(0, width * POSITION - 6),
    ahead: mean(width * POSITION + 6, width),
  };
}

it.each(VERTICAL_LOOKS.flatMap((look) => [true, false].map((dim) => [look, dim] as const)))(
  'darkens the part played alone in %s (the part not played dimmed: %s)',
  (look, dim) => {
    const plain = sides(look, { dim });
    const dimmed = sides(look, { dim, dimPlayed: true });
    expect(dimmed.played).toBeLessThan(plain.played - 1);
    expect(dimmed.ahead).toBeCloseTo(plain.ahead, 1);
    expect(sides(look, { dim, dimPlayed: false })).toEqual(plain);
  },
);
