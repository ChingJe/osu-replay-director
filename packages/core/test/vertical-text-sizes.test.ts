/** How large the texts of the vertical styles come out in their own fonts: 28 px is read on a phone, 26 at the least. */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { savedElementClips } from '../src/edit/preset-tracks.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { IDENTITY, compose, own } from '../src/style-folders/frame-affine.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import { modIconRef } from '../src/style-packs/run/mod-icon-items.ts';
import { frameIn } from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';
import { VERTICAL_LOOKS as LOOKS } from './vertical-fixtures.ts';

interface Written {
  readonly text: string;
  readonly size: number;
}

/** A row that is drawn a few hundredths smaller to fit its room is as readable. */
const TOLERANCE = 0.7;
const DIFFICULTIES = [
  'Crimson Insane',
  'Collab Extreme',
  'Celestial Extra',
  'Beyond Reality',
  'Final Tragedy',
  'Midnight Insane',
  'Scatter The Winds',
];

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
  const textsOf = (element: string, values: NonNullable<PackState['values']>) => {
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
    for (const id of ['global-number', 'mod-acronym'])
      expect(texts.get(id)!.size, id).toBeGreaterThanOrEqual(least - TOLERANCE);
  });

  it.each([
    [[], 8888],
    [[], 88_888],
    [[], 888_888],
    [[], 8_888_888],
    [['HD', 'DT', 'CL'], 88_888],
  ])('have the global rank large enough to read beside %j at %i', (mods, rank) => {
    const { text, size } = textsOf('playerInfo', {
      'player.globalRank': rank,
      ...(mods.length === 0 ? {} : { 'play.modList': mods.map((acronym) => ({ acronym })) }),
    }).get('global-number')!;
    expect(text).toBe(`#${rank.toLocaleString('en')}`);
    expect(size).toBeGreaterThanOrEqual(28 - TOLERANCE);
  });

  const speeds = (icons: boolean, mods: readonly string[], rate: number, normal = 1.5) => {
    const id = `builtin:playerInfo.${look}-vertical`;
    const { manifest } = BUILTIN_PACKS.find((pack) => pack.manifest.id === id)!;
    const values = {
      'player.globalRank': 1_234_567,
      'play.modList': mods.map((acronym) => ({
        acronym,
        ...(icons ? { icon: modIconRef('skin:a', acronym), 'icon.aspect': 22 / 17 } : {}),
      })),
      rate,
      'rate.normal': normal,
    };
    const frame = frameIn(manifest, { name: 'speed', values, measurer }, theme);
    return { texts: written(frame), found: checkTextBoxes(frame, manifest.box, measurer) };
  };

  it.each([false, true])('write a speed of its own after its mod (icons: %s)', (icons) => {
    for (const mods of [
      ['HD', 'DT'],
      ['HD', 'HR', 'DT'],
    ]) {
      const { texts, found } = speeds(icons, mods, 1.15);
      expect(found.violations).toEqual([]);
      const sizes = new Map(texts);
      expect(sizes.get('global-number')!.text).toBe('#1,234,567');
      expect(sizes.get('mod-speed-text')!.text).toBe('1.15×');
      const least = mods.length === 2 ? 26 : 23;
      for (const id of ['global-number', 'mod-speed-text', ...(icons ? [] : ['mod-acronym'])])
        expect(sizes.get(id)!.size, `${id} beside ${mods}`).toBeGreaterThanOrEqual(
          least - TOLERANCE,
        );
    }
  });

  it.each(['0.50×', '0.60×', '0.88×', '0.90×', '1.15×', '2.00×'])('have room for %s', (speed) => {
    const { texts, found } = speeds(false, ['HD', 'DT'], Number.parseFloat(speed));
    expect(found.violations).toEqual([]);
    const { text, size } = new Map(texts).get('mod-speed-text')!;
    expect(text).toBe(speed);
    expect(size).toBeGreaterThanOrEqual(26 - TOLERANCE);
  });

  it('write the speed once, where its mod is, and not the usual one', () => {
    const shown = (mods: readonly string[], rate: number, normal?: number) =>
      speeds(false, mods, rate, normal)
        .texts.filter(([id]) => id?.startsWith('mod-'))
        .map(([, { text }]) => text);
    expect(shown(['DT', 'FL'], 1.3)).toEqual(['DT', '1.30×', 'FL']);
    expect(shown(['HT'], 0.9, 0.75)).toEqual(['HT', '0.90×']);
    expect(shown(['DC'], 0.8, 0.75)).toEqual(['DC', '0.80×']);
    expect(shown(['NC'], 1.3)).toEqual(['NC', '1.30×']);
    expect(shown(['NC'], 1.5)).toEqual(['NC']);
    expect(shown(['HD'], 1, 1)).toEqual(['HD']);
  });

  it.each(DIFFICULTIES)('have room for a difficulty called %s', (name) => {
    const { text, size } = textsOf('mapInfo', {
      'beatmap.version': name,
      'beatmap.stars.text': '6.78',
    }).get('difficulty')!;
    expect(text.replace(/^\[|\]$/gu, '').toLowerCase()).toBe(name.toLowerCase());
    expect(size).toBeGreaterThanOrEqual(26);
  });

  it('are as large in the elements the layout preset takes from the horizontal look', () => {
    const preset = BUILTIN_LAYOUT_PRESETS.find(({ id }) => id === `builtin:${look}-vertical`)!;
    const small: string[] = [];
    let seen = 0;
    for (const { type, styleId, options, transform } of savedElementClips(preset.parts.tracks)) {
      const pack = BUILTIN_PACKS.find(({ manifest }) => manifest.id === styleId);
      if (pack === undefined || !['health', 'hitError', 'accuracy', 'strainGraph'].includes(type))
        continue;
      const { manifest } = pack;
      const scale = (transform.rect ?? manifest.box).height / manifest.box.height;
      const frame = frameIn(manifest, { name: 'sizes', params: options, measurer }, theme);
      for (const [id, { text, size }] of written(frame)) {
        seen += 1;
        if (size * scale < 26) small.push(`${type} ${id} ${text} ${size * scale}`);
      }
    }
    expect(seen).toBeGreaterThan(3);
    expect(small).toEqual([]);
  });
});
