import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import { byId } from './card-fixtures.ts';
import { frameIn } from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';
import { VERTICAL_LOOKS } from './vertical-fixtures.ts';

const SMALLEST = 28;

describe.each(VERTICAL_LOOKS)('at the top of a vertical video in %s', (look) => {
  const theme = BUILTIN_THEMES[look];
  const measurer = fontMeasurer(theme.fonts);

  /** The text `id` and the size it is drawn at, px of the 1080 × 1920 frame. */
  const drawn = (type: string, id: string, values: PackState['values']) => {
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
  };

  it.each([8888, 88_888, 888_888, 8_888_888])(
    'the global rank %i is large enough to read beside two mods',
    (rank) => {
      const { text, size } = drawn('playerInfo', 'global-number', { 'player.globalRank': rank });
      expect(text).toBe(`#${rank.toLocaleString('en')}`);
      expect(size).toBeGreaterThanOrEqual(SMALLEST);
    },
  );

  it('the global rank of five digits is too beside three', () => {
    const values = {
      'player.globalRank': 88_888,
      'play.modList': [{ acronym: 'HD' }, { acronym: 'DT' }, { acronym: 'CL' }],
    };
    expect(drawn('playerInfo', 'global-number', values).size).toBeGreaterThanOrEqual(SMALLEST);
  });
});
