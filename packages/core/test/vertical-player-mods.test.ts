/**
 * The player of a vertical video with many mods: the global rank written short, the mods in the
 * row of the name when that is not enough, and a skin's icons clear of Arcade's rank plate.
 */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { compose, corners, IDENTITY, own } from '../../../test-support/frame-affine.ts';
import type { Map2 } from '../../../test-support/frame-affine.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import { modIconRef } from '../src/style-packs/run/mod-icon-items.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import { frameIn } from './set-pack-states.ts';
import { VERTICAL_LOOKS as LOOKS, written } from './vertical-fixtures.ts';
import { themeIdOfLook } from '../src/theme/looks.ts';

/** A row that is drawn a few hundredths smaller to fit its room is as readable. */
const LEAST = 26 - 0.7;
const MODS = ['HD', 'DT', 'HR', 'FL', 'NF', 'SO', 'SD', 'EZ'];

interface Play {
  readonly mods: number;
  readonly rank: number;
  readonly speed?: boolean;
  readonly name?: string;
  /** Whether a skin draws the mods, or how wide its icons are against their height. */
  readonly icons?: boolean | number;
}

function playerOf(look: (typeof LOOKS)[number], play: Play) {
  const aspect = play.icons === true ? 22 / 17 : play.icons || undefined;
  const theme = BUILTIN_THEMES[themeIdOfLook(look)];
  const measurer = fontMeasurer(theme.fonts);
  const id = `builtin:playerInfo.${look}-vertical`;
  const { manifest } = BUILTIN_PACKS.find((pack) => pack.manifest.id === id)!;
  const values = {
    'player.globalRank': play.rank,
    'player.name': play.name ?? 'Made Up Name',
    'play.modList': MODS.slice(0, play.mods).map((acronym) => ({
      acronym,
      ...(aspect === undefined
        ? {}
        : { icon: modIconRef('skin:a', acronym), 'icon.aspect': aspect }),
    })),
    'play.hasModIcons': aspect !== undefined,
    rate: play.speed === true ? 1.15 : 1.5,
    'rate.normal': 1.5,
  };
  const frame = frameIn(manifest, { name: 'mods', values, measurer }, theme);
  const texts = written(frame).map(([node, text]) => ({ id: node ?? '', ...text }));
  return {
    frame,
    rank: texts.find((text) => text.id.startsWith('global-number'))!,
    mods: texts.filter((text) => /^mod-(acronym|speed-text)/u.test(text.id)),
    name: texts.find((text) => text.id === 'name' || text.id === 'name-up'),
    /** Whether the mods stand in the row of the name. */
    up:
      aspect !== undefined
        ? drawnBoxes(frame, 'mod-icon-up').length > 0
        : texts.some((text) => text.id === 'mod-acronym-up'),
    problems: checkTextBoxes(frame, manifest.box, measurer).violations,
  };
}

/** The boxes of the pictures and polygons of `nodes` whose id is `id`, in the frame's pixels. */
function drawnBoxes(nodes: readonly FrameNode[], id: string, outer: Map2 = IDENTITY) {
  return nodes.flatMap((node): [number, number, number, number][] => {
    const map = compose(outer, own(node));
    if (node.type === 'group') return drawnBoxes(node.children, id, map);
    if (node.id !== id) return [];
    if (node.type === 'image') {
      const { width, height } = node;
      return [
        corners(map, [
          [0, 0],
          [width, 0],
          [width, height],
          [0, height],
        ]),
      ];
    }
    if (node.type !== 'polygon') return [];
    const flat = node.points;
    return [
      corners(
        map,
        flat.flatMap((x, at) => (at % 2 === 0 ? [[x, flat[at + 1]!]] : [])) as [number, number][],
      ),
    ];
  });
}

describe.each(LOOKS)('the vertical player of %s with many mods', (look) => {
  it.each([
    [1_239_999, '#1.24M'],
    [1_234_567, '#1.24M'],
    [999_999, '#1M'],
    [123_456, '#124K'],
    [12_300, '#12.3K'],
  ])('writes the rank %i short, never as a better place (%s)', (rank, short) => {
    expect(playerOf(look, { mods: 5, rank, speed: true }).rank.text).toBe(short);
  });

  it('writes a rank under 10,000 with all its digits', () => {
    expect(playerOf(look, { mods: 5, rank: 9999, speed: true }).rank.text).toBe('#9,999');
  });

  it('writes a long rank with all its digits beside two mods or none', () => {
    for (const mods of [0, 2])
      expect(playerOf(look, { mods, rank: 1_234_567 }).rank.text).toBe('#1,234,567');
  });

  it.each([
    { mods: 3, speed: true },
    { mods: 4, speed: false },
  ])('keeps $mods mods (speed: $speed) readable beside seven digits', (play) => {
    for (const icons of [false, true]) {
      const drawn = playerOf(look, { ...play, rank: 1_234_567, icons });
      // Arcade's rank plate leaves three icons and a speed a little less room.
      const least = look === 'arcade' && icons && play.speed ? 24 : LEAST;
      for (const mod of drawn.mods) expect(mod.size, mod.id).toBeGreaterThanOrEqual(least);
      expect(drawn.problems).toEqual([]);
    }
  });

  it.each([false, true])('has a name that reads and nothing run together (icons: %s)', (icons) => {
    for (const name of ['Ab', 'Made Up Name', 'WWWWWWWWWWWWWWW'])
      for (let mods = 1; mods <= MODS.length; mods++) {
        const drawn = playerOf(look, { mods, rank: 1_234_567, speed: true, name, icons });
        expect(drawn.problems.filter((p) => p.rule !== 'squashed')).toEqual([]);
      }
  });
});

/** Hairline writes the name in the row of the mods already. */
/** The fewest mods of each look that go up beside a short name. */
const UP = { arc: 6, block: 5, arcade: 5, riso: 5, visor: 6, facet: 5 } as const;

describe.each(LOOKS.filter((look) => look !== 'hairline'))(
  'the vertical player of %s when the short rank is not enough',
  (look) => {
    it('puts the mods in the row of a short name, at their full size', () => {
      const alone = playerOf(look, { mods: 1, rank: 1_234_567 });
      const mods = UP[look as keyof typeof UP];
      const moved = playerOf(look, { mods, rank: 1_234_567, name: 'Ab' });
      expect(moved.up).toBe(true);
      expect(moved.rank.text).toBe('#1,234,567');
      expect(moved.mods).toHaveLength(mods);
      for (const mod of moved.mods) expect(mod.size).toBeGreaterThan(alone.mods[0]!.size - 0.1);
      expect(moved.name!.size).toBeGreaterThanOrEqual(LEAST);
      expect(moved.problems).toEqual([]);
    });

    it('leaves them beside the rank when the name leaves no room', () => {
      const drawn = playerOf(look, { mods: 6, rank: 1_234_567, name: 'Made Up Long Name' });
      expect(drawn.up).toBe(false);
      expect(drawn.rank.text).toBe('#1.24M');
    });
  },
);

describe('the icons of Arcade beside the slanted plate of the rank', () => {
  it('start past the plate', () => {
    const { frame } = playerOf('arcade', { mods: 2, rank: 1_234_567, icons: true });
    const [slab] = drawnBoxes(frame, 'rank-slab');
    const icons = drawnBoxes(frame, 'mod-icon');
    expect(icons).toHaveLength(2);
    expect(Math.min(...icons.map((icon) => icon[0]))).toBeGreaterThanOrEqual(slab![2] + 2);
  });
});

describe('what reads in the vertical player with many mods', () => {
  it.each([
    ['arc', { mods: 3, rank: 123_456, speed: true, icons: 1 }],
    ['facet', { mods: 2, rank: 1_234_567, speed: true, icons: 1 }],
    ['arc', { mods: 2, rank: 1_234_567, speed: true }],
  ] as const)('is left as it is in %s: %o', (look, play) => {
    const drawn = playerOf(look, play);
    expect(drawn.rank.text).toBe(`#${play.rank.toLocaleString('en-US')}`);
    expect(drawn.rank.size).toBeGreaterThanOrEqual(LEAST);
    for (const mod of drawn.mods) expect(mod.size, mod.id).toBeGreaterThanOrEqual(LEAST);
  });
});

describe.each(LOOKS)('the rank of %s beside a skin’s icons', (look) => {
  it('is written short rather than drawn under 26 px beside square icons', () => {
    for (let mods = 1; mods <= MODS.length; mods++) {
      const { rank } = playerOf(look, { mods, rank: 1_234_567, icons: 1 });
      if (rank.text === '#1,234,567')
        expect(rank.size, `${mods} mods`).toBeGreaterThanOrEqual(LEAST);
    }
  });
});

describe('the rank beside four wide icons', () => {
  it('is written short in Arcade, whose slab squeezes it already', () => {
    const { rank } = playerOf('arcade', { mods: 4, rank: 1_234_567, icons: true });
    expect(rank.text).toBe('#1.24M');
    expect(rank.size).toBeGreaterThanOrEqual(LEAST);
  });
});

describe('a speed beside Arcade’s icons', () => {
  it.each([1, 22 / 17])('is clear of the icon after it (%d wide)', (icons) => {
    const { frame } = playerOf('arcade', { mods: 3, rank: 1234, speed: true, icons });
    const { manifest } = BUILTIN_PACKS.find(
      (pack) => pack.manifest.id === 'builtin:playerInfo.arcade-vertical',
    )!;
    const measurer = fontMeasurer(BUILTIN_THEMES.arcade.fonts);
    const speed = checkTextBoxes(frame, manifest.box, measurer).texts.find(
      (text) => text.id === 'mod-speed-text',
    )!;
    const after = drawnBoxes(frame, 'mod-icon').filter((icon) => icon[0] > speed.x0);
    expect(after).toHaveLength(1);
    expect(after[0]![0]).toBeGreaterThanOrEqual(speed.x1);
  });
});
