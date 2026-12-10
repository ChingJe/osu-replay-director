/**
 * Packs of anyone, of format versions 2 and 3, that space the letters of their texts by the
 * theme's letter spacing and say nothing about how the spacing should fit: with the widest
 * spacing a theme can have, the frame they give is the one recorded before the format had a way
 * to fit it, so nothing shrinks a text for them. The hashes are of the whole frame tree.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { themeValues } from '../src/style-packs/run/theme-values.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { validateStylePack } from '../src/style-packs/validate.ts';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import { minimalPack } from './style-pack-fixtures.ts';
import { MEASURER, frameOf } from './style-pack-run-fixtures.ts';

const WIDEST = themeValues({
  ...CLASSIC_THEME,
  text: { ...CLASSIC_THEME.text, letterSpacing: 0.5, uppercaseLabels: true },
});

const SPACED = {
  size: 20,
  letterSpacing: 'theme.letterSpacing * 20',
};

/** Texts with and without a box, squeezed sideways or evenly, cut or not, on a plate, aligned each way. */
function texts(version: number): unknown[] {
  const nodes: Record<string, unknown>[] = [
    { type: 'text', text: 'Plain label', x: 0, y: 10, ...SPACED },
    { type: 'text', text: 'Squeezed label', x: 0, y: 30, maxWidth: 120, shrink: 'x', ...SPACED },
    { type: 'text', text: 'Scaled label', x: 0, y: 50, maxWidth: 120, shrink: 'both', ...SPACED },
    {
      type: 'text',
      text: 'Centred label',
      x: 150,
      y: 70,
      align: 'center',
      maxWidth: 140,
      shrink: 'both',
      minShrink: 0.6,
      ...SPACED,
    },
    {
      type: 'text',
      text: 'Right label',
      x: 300,
      y: 90,
      align: 'right',
      valign: 'baseline',
      maxWidth: 100,
      shrink: 'x',
      ...SPACED,
    },
  ];
  if (version >= 3) {
    nodes.push(
      {
        type: 'text',
        text: 'A long label that is cut',
        x: 0,
        y: 110,
        maxWidth: 130,
        shrink: 'both',
        minShrink: 0.8,
        overflow: 'ellipsis',
        ...SPACED,
      },
      {
        type: 'text',
        text: 'Capital edge',
        x: 0,
        y: 130,
        textEdge: 'cap',
        valign: 'middle',
        ...SPACED,
      },
    );
  }
  return nodes;
}

function frameHash(version: number, measurer: typeof MEASURER): string {
  const json = {
    ...minimalPack(),
    formatVersion: version,
    id: 'test:score.spaced',
    box: { width: 320, height: 160, resize: 'scale' },
    root: texts(version),
  };
  const result = validateStylePack(json, ['style.json']);
  if (!result.ok) throw new Error(result.errors.map((e) => `${e.path}: ${e.message}`).join('\n'));
  const frame = frameOf(result.pack.manifest, { theme: Object.fromEntries(WIDEST), measurer });
  return createHash('sha256').update(JSON.stringify(frame)).digest('hex').slice(0, 16);
}

/** Recorded with the program as it was before `fitSpacing` existed. */
const RECORDED: Record<string, string> = {
  '2|fixed-width': '56fdeb205fff1d36',
  '2|pessimistic': '033ac23e73cac411',
  '3|fixed-width': '75960c07fc04b745',
  '3|pessimistic': '00e4d0368df785df',
};

describe('a pack of anyone that spaces its letters by the theme, at the widest spacing', () => {
  for (const version of [2, 3]) {
    for (const [name, measurer] of [
      ['fixed-width', MEASURER],
      ['pessimistic', PESSIMISTIC_MEASURER],
    ] as const) {
      it(`of format version ${version} draws the frame it drew before (${name})`, () => {
        expect(frameHash(version, measurer)).toBe(RECORDED[`${version}|${name}`]);
      });
    }
  }
});
