/** Every style of the combo writes its thousands with a comma, and a combo of five digits fits its box. */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { COMBO_BOX } from '../src/style-packs/builtin/combo-box.ts';
import { COMBO_CLASSIC } from '../src/style-packs/builtin/combo-classic.ts';
import { COMBO_SMALL } from '../src/style-packs/builtin/combo-small.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { Value } from '../src/style-packs/run/values.ts';
import { CLASSIC_THEME, DIRECTOR_THEME } from '../src/theme/theme.ts';
import { checkedPacks, frameIn } from './set-pack-states.ts';
import type { CheckedPack } from './set-pack-states.ts';

const STYLES: readonly CheckedPack[] = [
  { manifest: COMBO_BOX, theme: DIRECTOR_THEME },
  { manifest: COMBO_CLASSIC, theme: CLASSIC_THEME },
  { manifest: COMBO_SMALL, theme: CLASSIC_THEME },
  ...checkedPacks().filter(({ manifest }) => manifest.type === 'combo'),
];

function drawn({ manifest, theme }: CheckedPack, combo: number, params: Record<string, Value>) {
  const measurer = fontMeasurer(theme.fonts);
  const values = { combo, 'combo.max': combo, 'beatmap.maxCombo': combo, 'count.miss': 0 };
  const frame = frameIn(manifest, { name: 'combo', measurer, values, params }, theme);
  return checkTextBoxes(frame, manifest.box, measurer, theme.fonts);
}

describe('the thousands of the combo', () => {
  it('are looked at in every style there is', () => {
    const ids = BUILTIN_PACKS.map(({ manifest }) => manifest).filter(
      ({ type }) => type === 'combo',
    );
    expect(STYLES.map(({ manifest }) => manifest.id).sort()).toEqual(
      ids.map(({ id }) => id).sort(),
    );
  });

  for (const style of STYLES) {
    it(`have a comma, in ${style.manifest.id}`, () => {
      const value = (combo: number) =>
        drawn(style, combo, {})
          .texts.find((text) => text.id === 'value')
          ?.text.replace(/x$/, '');
      expect([0, 999, 1000, 12_345].map(value)).toEqual(['0', '999', '1,000', '12,345']);
    });

    it(`has the tail of the comma inside its box, in ${style.manifest.id}`, () => {
      const { texts } = drawn(style, 1234, {});
      const value = texts.find((text) => text.id === 'value');
      expect(value?.commas).toBeGreaterThan(0);
      expect(value!.commas).toBeLessThanOrEqual(style.manifest.box.height + 0.5);
    });

    it(`fit with five digits, in ${style.manifest.id}`, () => {
      for (const combo of [8888, 12_345, 88_888]) {
        for (const max of [true, false]) {
          const { texts, violations } = drawn(style, combo, { max });
          expect(violations).toEqual([]);
          for (const text of texts) expect(text.shrink, text.text).toBeGreaterThan(0.85);
        }
      }
    });
  }
});
