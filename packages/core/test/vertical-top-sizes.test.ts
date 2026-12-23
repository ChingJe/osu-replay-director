import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { LookId } from '../src/theme/looks.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import { byId } from './card-fixtures.ts';
import { frameIn } from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';
import { VERTICAL_LOOKS } from './vertical-fixtures.ts';

type PackValues = NonNullable<PackState['values']>;

const SMALLEST = 28;

/** The text `id` and the size it is drawn at, px of the 1080 × 1920 frame. */
function drawn(look: LookId, type: string, id: string, values: PackValues) {
  const theme = BUILTIN_THEMES[look];
  const measurer = fontMeasurer(theme.fonts);
  const { manifest } = BUILTIN_PACKS.find(
    (pack) => pack.manifest.id === `builtin:${type}.${look}-vertical`,
  )!;
  const frame = frameIn(manifest, { name: 'size', values, measurer }, theme);
  const { text, size, y0, y1 } = checkTextBoxes(frame, manifest.box).texts.find(
    (found) => found.id === id,
  )!;
  const { node } = byId(frame, id)!;
  const { ascent, descent } = measurer.measure({
    text,
    font: node.type === 'text' ? node.font : '',
    size,
    weight: 400,
    letterSpacing: 0,
    tabular: false,
    shadowDistance: 0,
  });
  return { text, size: (size * (y1 - y0)) / (ascent + descent) };
}

describe.each(VERTICAL_LOOKS)('the global rank at the top of a vertical video in %s', (look) => {
  it.each([8888, 88_888, 888_888, 8_888_888])('is large enough to read at %i', (rank) => {
    const values = { 'player.globalRank': rank };
    const { text, size } = drawn(look, 'playerInfo', 'global-number', values);
    expect(text).toBe(`#${rank.toLocaleString('en')}`);
    expect(size).toBeGreaterThanOrEqual(SMALLEST);
  });

  it('is large enough to read with five digits beside three mods', () => {
    const values = {
      'player.globalRank': 88_888,
      'play.modList': [{ acronym: 'HD' }, { acronym: 'DT' }, { acronym: 'CL' }],
    };
    const { size } = drawn(look, 'playerInfo', 'global-number', values);
    expect(size).toBeGreaterThanOrEqual(SMALLEST);
  });
});

describe.each(['block', 'hairline', 'arcade'] as const)(
  'the name of the difficulty at the top of a vertical video in %s',
  (look) => {
    it.each(['Collab Extreme', 'Celestial Extra', 'Beyond Reality', 'Final Tragedy'])(
      'is whole and large enough to read: %s',
      (version) => {
        const values = { 'beatmap.version': version, 'beatmap.stars.text': '8.88' };
        const { text, size } = drawn(look, 'mapInfo', 'difficulty', values);
        expect(text.toLowerCase()).toBe(version.toLowerCase());
        expect(size).toBeGreaterThanOrEqual(SMALLEST);
      },
    );
  },
);
