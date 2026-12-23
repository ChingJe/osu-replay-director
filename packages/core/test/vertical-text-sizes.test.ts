/** How large the texts of the vertical styles come out in their own fonts: 28 px is read on a phone. */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { IDENTITY, compose, own } from '../src/style-folders/frame-affine.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import { frameIn } from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';
import { VERTICAL_LOOKS as LOOKS } from './vertical-fixtures.ts';

interface Written {
  readonly text: string;
  readonly size: number;
}

function written(nodes: readonly FrameNode[], outer = IDENTITY): [string | null, Written][] {
  return nodes.flatMap((node) => {
    const map = compose(outer, own(node));
    if (node.type === 'group') return written(node.children, map);
    if (node.type !== 'text' || node.text === '') return [];
    const { size, shrink, text } = node satisfies TextFrame;
    const drawn = size * shrink * Math.sqrt(Math.abs(map.a * map.d - map.b * map.c));
    return [[node.id, { text, size: drawn }]];
  });
}

describe.each(LOOKS)('the texts of %s in its own fonts', (look) => {
  const theme = BUILTIN_THEMES[look];
  const measurer = fontMeasurer(theme.fonts);
  const textsOf = (element: string, values: PackState['values']) => {
    const id = `builtin:${element}.${look}-vertical`;
    const { manifest } = BUILTIN_PACKS.find((pack) => pack.manifest.id === id)!;
    return new Map(written(frameIn(manifest, { name: 'sizes', values, measurer }, theme)));
  };

  it.each([
    [['HD', 'DT'], 28],
    [['HD', 'HR', 'DT'], 26],
  ])('keep the mods %j readable beside a global rank of six digits', (mods, least) => {
    const texts = textsOf('playerInfo', {
      'player.globalRank': 123_456,
      'play.modList': mods.map((acronym) => ({ acronym })),
    });
    expect(texts.get('global-number')?.text).toBe('#123,456');
    // A mod written a hundredth smaller to stand in its plate is as readable.
    for (const id of ['global-number', 'mod-acronym'])
      expect(texts.get(id)!.size, id).toBeGreaterThanOrEqual(least - 0.3);
  });

  it.each(['Crimson Insane', 'Collab Extreme'])('have room for a difficulty called %s', (name) => {
    const { text, size } = textsOf('mapInfo', {
      'beatmap.version': name,
      'beatmap.stars.text': '6.78',
    }).get('difficulty')!;
    expect(text.replace(/^\[|\]$/gu, '')).toBe(name);
    expect(size).toBeGreaterThanOrEqual(28);
  });
});
