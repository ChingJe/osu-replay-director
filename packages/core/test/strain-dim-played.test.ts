import { expect, it } from 'vitest';
import { savedElementClips } from '../src/edit/preset-tracks.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { isEnabled } from '../src/style-packs/evaluate.ts';
import { TIME } from '../src/style-folders/hud-states.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import { colourAt, contrast, paintedOf } from './painted-frame.ts';
import type { Rgb } from './painted-frame.ts';
import { frameIn } from './set-pack-states.ts';
import { VERTICAL_LOOKS } from './vertical-fixtures.ts';
import { themeIdOfLook } from '../src/theme/looks.ts';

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
      BUILTIN_THEMES[themeIdOfLook(look)],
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

it('has a white title read on the whole paper of the vertical Riso layout preset', () => {
  const preset = BUILTIN_LAYOUT_PRESETS.find(({ id }) => id === 'builtin:riso-vertical')!;
  const { options } = savedElementClips(preset.parts.tracks).find(
    ({ type }) => type === 'strainGraph',
  )!;
  const { manifest } = BUILTIN_PACKS.find(
    (pack) => pack.manifest.id === 'builtin:strainGraph.riso',
  )!;
  const least = (darkPaper: boolean): number => {
    const colours = new Set(['aim', 'speed', 'reading']);
    const params = {
      ...Object.fromEntries(Object.entries(options).filter(([key]) => !colours.has(key))),
      darkPaper,
    };
    const shapes = paintedOf(
      frameIn(
        manifest,
        { name: 'paper', params: params as never, values: { 'strains.position': 0 } },
        BUILTIN_THEMES['riso-2'],
        TIME,
      ),
    );
    const { width, height } = manifest.box;
    const found = Array.from({ length: 400 }, (_, index) => [
      8 + ((width - 16) * (index % 20)) / 19,
      8 + ((height - 16) * Math.floor(index / 20)) / 19,
    ]);
    return Math.min(
      ...found.map(([x, y]) => contrast(WHITE, colourAt(shapes, WHITE, [x!, y!] as const))),
    );
  };
  expect(options.darkPaper).toBe(true);
  expect(least(true)).toBeGreaterThanOrEqual(4.5);
  expect(least(false)).toBeLessThan(1.5);
});

it('greys the dimming of the part played in Riso while the graph is on dark paper', () => {
  const { manifest } = BUILTIN_PACKS.find(
    (pack) => pack.manifest.id === 'builtin:strainGraph.riso',
  )!;
  const { enabledIf } = manifest.params!.find(({ key }) => key === 'dimPlayed')!;
  expect(enabledIf).toBeDefined();
  expect(isEnabled(enabledIf!, { darkPaper: true })).toBe(false);
  expect(isEnabled(enabledIf!, { darkPaper: false })).toBe(true);
  const drawn = (dimPlayed: boolean) => sides('riso', { darkPaper: true, dimPlayed });
  expect(drawn(true)).toEqual(drawn(false));
});
