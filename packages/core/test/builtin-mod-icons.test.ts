/**
 * The mods of a leaderboard row in the five built-in looks when the clip chose a skin: an icon
 * for each mod the skin has one for, a small badge for each it has none for, the icons laid over
 * each other when they do not fit the column, and the plate with the acronyms written together
 * (as before) when none of the row's mods has an icon.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { modIconRef } from '../src/style-packs/run/mod-icon-items.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import type { Item, Value } from '../src/style-packs/run/values.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { PACK_STATES, checkedPacks, frameIn, stateInputs } from './set-pack-states.ts';
import { lookOfPack } from '../../../test-support/look-of-pack.ts';

const WIDE = 22 / 17;

/** A mod of the skin: its picture and the shape after trimming. */
function icon(acronym: string, aspect = WIDE): Item {
  return { acronym, icon: modIconRef('skin:a', acronym), 'icon.aspect': aspect };
}

/** The rows of the sample leaderboard (as the checked states draw it), with their mods given by `mods` (one list for each row). */
function boardOf(
  manifest: StylePackManifest,
  mods: readonly (readonly Item[])[],
): { rows: Item[]; rowMods: Item[] } {
  const normal = PACK_STATES.find((state) => state.name === 'normal')!;
  const sample = (stateInputs(manifest, normal).values['leaderboard.rows'] as Item[]).slice(0, 4);
  const flat: Item[] = [];
  const rows = sample.map((row, at): Item => {
    const own = mods[at] ?? [];
    const start = flat.length;
    flat.push(...own);
    return {
      ...row,
      mods: own.map((mod) => mod.acronym).join(''),
      modStart: start,
      modEnd: flat.length,
      hasModIcons: own.some((mod) => mod.icon !== undefined),
    };
  });
  return { rows, rowMods: flat };
}

const PACKS = checkedPacks().filter(
  ({ manifest }) =>
    lookOfPack(manifest.id) !== null &&
    manifest.orientation === undefined &&
    manifest.id.startsWith('builtin:leaderboard.'),
);

/** Every node under `nodes` with the id `id`, depth first. */
function find(nodes: readonly FrameNode[], id: string): FrameNode[] {
  return nodes.flatMap((node) => [
    ...(node.id === id ? [node] : []),
    ...(node.type === 'group' ? find(node.children, id) : []),
  ]);
}

/** The first row group of the frame of `manifest` drawn with `rows` and `rowMods`. */
function rowFrames(
  manifest: StylePackManifest,
  theme: Parameters<typeof frameIn>[2],
  rows: Item[],
  rowMods: Item[],
): FrameNode[] {
  return frameIn(
    manifest,
    { name: 'mod-icons', values: { 'leaderboard.rows': rows, 'leaderboard.rowMods': rowMods } },
    theme,
  );
}

describe.each(PACKS.map(({ manifest, theme }) => [manifest.id, manifest, theme] as const))(
  '%s with the icons of a skin',
  (_id, manifest, theme) => {
    it('draws an icon for each mod that has one, 16 high, over each other, and no plate', () => {
      const { rows, rowMods } = boardOf(manifest, [[icon('HD'), icon('DT')], [], [], []]);
      const frame = rowFrames(manifest, theme, rows, rowMods);
      const first = find(frame, 'row')[0]!;
      const icons = find([first], 'mod-icon');
      expect(icons).toHaveLength(2);
      for (const picture of icons) {
        expect(picture.type).toBe('image');
        expect(picture.height).toBe(16);
        expect(picture.width).toBeCloseTo(16 * WIDE, 6);
      }
      // The row has the plate no more: its mods are the icons.
      expect(find([first], 'mods')).toHaveLength(0);
      expect(find([first], 'mods-text')).toHaveLength(0);
      expect(find([first], 'mods-plate')).toHaveLength(0);
      // The second stands over the first: it comes after it, and the first shows only part.
      const [one, two] = icons;
      const slots = find([first], 'mod');
      expect(slots).toHaveLength(2);
      const shown = slots[1]!.x - slots[0]!.x;
      expect(shown).toBeGreaterThan(0.3 * one!.width);
      // They overlap only where the two do not fit side by side in the column.
      const [column] = find([first], 'mod-icons');
      const fits = one!.width + two!.width <= column!.width;
      if (fits) expect(shown).toBeCloseTo(one!.width, 6);
      else expect(shown).toBeLessThan(one!.width);
      expect(two!.width).toBeCloseTo(one!.width, 6);
    });

    it('writes the mods as before, on the plate, when none of the row’s mods has an icon', () => {
      const { rows, rowMods } = boardOf(manifest, [
        [{ acronym: 'HD' }, { acronym: 'DT' }],
        [],
        [],
        [],
      ]);
      const first = find(rowFrames(manifest, theme, rows, rowMods), 'row')[0]!;
      expect(find([first], 'mod-icon')).toHaveLength(0);
      expect(find([first], 'mod-icons')).toHaveLength(0);
      // The plate's writing (the Hairline has the writing alone).
      expect(find([first], 'mods-text').length + find([first], 'mods').length).toBeGreaterThan(0);
    });

    it('draws a badge, as high as the icons, for a mod without an icon beside one with', () => {
      const { rows, rowMods } = boardOf(manifest, [[icon('HD'), { acronym: 'CL' }], [], [], []]);
      const first = find(rowFrames(manifest, theme, rows, rowMods), 'row')[0]!;
      expect(find([first], 'mod-icon')).toHaveLength(1);
      const badges = find([first], 'mod-badge');
      expect(badges).toHaveLength(1);
      expect(badges[0]!.height).toBe(16);
      const writing = find([first], 'mod-badge-text');
      expect(writing).toHaveLength(1);
      expect(writing[0]!.type === 'text' && writing[0]!.text).toBe('CL');
    });

    it('keeps every mod inside the column, drawing a long row smaller, never leaving one out', () => {
      const many = ['HD', 'DT', 'HR', 'FL', 'SD', 'NF'].map((mod) => icon(mod));
      const { rows, rowMods } = boardOf(manifest, [many, [], [], []]);
      const first = find(rowFrames(manifest, theme, rows, rowMods), 'row')[0]!;
      expect(find([first], 'mod-icon')).toHaveLength(6);
      const [fit] = find([first], 'mod-icons-row');
      const [column] = find([first], 'mod-icons');
      expect(fit!.width * fit!.scaleX).toBeLessThanOrEqual(column!.width + 1e-6);
      expect(fit!.scaleX).toBeLessThan(1);
    });

    it('draws a square and a widest icon together, each whole in its own place, inside the column', () => {
      const mixed = [icon('HD', 1), icon('DT', 2.1), icon('HR', 1), icon('FL', 2.1)];
      const { rows, rowMods } = boardOf(manifest, [mixed, [], [], []]);
      const first = find(rowFrames(manifest, theme, rows, rowMods), 'row')[0]!;
      const pictures = find([first], 'mod-icon');
      expect(pictures.map((node) => node.width)).toEqual([16, 16 * 2.1, 16, 16 * 2.1]);
      const slots = find([first], 'mod');
      // They come in order, each later one on top of the one before.
      expect(slots.map((slot) => slot.x)).toEqual(
        [...slots.map((slot) => slot.x)].sort((a, b) => a - b),
      );
      // Each earlier one shows at least 30 % of its own width.
      for (let at = 0; at < 3; at++) {
        expect(slots[at + 1]!.x - slots[at]!.x).toBeGreaterThanOrEqual(
          0.3 * pictures[at]!.width - 1e-6,
        );
      }
      // The whole group, drawn smaller where it needs, ends inside the column.
      const [fit] = find([first], 'mod-icons-row');
      const [column] = find([first], 'mod-icons');
      expect(fit!.width * fit!.scaleX).toBeLessThanOrEqual(column!.width + 1e-6);
    });

    it('draws all of twenty mods in a row', () => {
      const mods = Array.from({ length: 20 }, (_, at) => icon(`M${at}`));
      const { rows, rowMods } = boardOf(manifest, [mods, [], [], []]);
      const first = find(rowFrames(manifest, theme, rows, rowMods), 'row')[0]!;
      expect(find([first], 'mod-icon')).toHaveLength(20);
    });

    it('draws a single icon on its own at the column’s left edge, shrunk when it is wider than the column', () => {
      const { rows, rowMods } = boardOf(manifest, [[icon('HD', 2.1)], [icon('DT', 1)], [], []]);
      const rowNodes = find(rowFrames(manifest, theme, rows, rowMods), 'row');
      const [wide] = find([rowNodes[0]!], 'mod-icons-row');
      const [column] = find([rowNodes[0]!], 'mod-icons');
      expect(wide!.width * wide!.scaleX).toBeLessThanOrEqual(column!.width + 1e-6);
      const [square] = find([rowNodes[1]!], 'mod-icon');
      expect(square!.width).toBe(16);
      const [slot] = find([rowNodes[1]!], 'mod');
      expect(slot!.x).toBe(0);
    });
  },
);

describe('the Arc leaderboard’s mods column', () => {
  const { manifest, theme } = PACKS.find((pack) => pack.manifest.id === 'builtin:leaderboard.arc')!;

  it('shows two 22:17 icons 16 high in its 32 wide column, the first showing about 11 of its 20.7', () => {
    const { rows, rowMods } = boardOf(manifest, [[icon('HD'), icon('DT')], [], [], []]);
    const first = find(rowFrames(manifest, theme, rows, rowMods), 'row')[0]!;
    const [column] = find([first], 'mod-icons');
    expect(column!.width).toBe(32);
    const [one, two] = find([first], 'mod');
    expect(one!.x).toBe(0);
    expect(two!.x).toBeCloseTo(11.29, 2);
    // The last one is drawn whole and ends inside the column.
    expect(two!.x + 16 * WIDE).toBeLessThanOrEqual(32 + 1e-6);
  });

  it('draws a row with three of them smaller than itself so that each shows at least 30 %', () => {
    const three = [icon('HD'), icon('DT'), icon('HR')];
    const { rows, rowMods } = boardOf(manifest, [three, [], [], []]);
    const first = find(rowFrames(manifest, theme, rows, rowMods), 'row')[0]!;
    const [a, b, c] = find([first], 'mod');
    expect(b!.x - a!.x).toBeGreaterThanOrEqual(0.3 * 16 * WIDE - 1e-6);
    expect(c!.x - b!.x).toBeGreaterThanOrEqual(0.3 * 16 * WIDE - 1e-6);
  });
});

describe('the player info’s second line', () => {
  const manifest = BUILTIN_PACKS.find(
    (entry) => entry.manifest.id === 'builtin:playerInfo.classic',
  )!.manifest;
  // The classic theme, as the other builtin packs of the file are drawn with it.
  const { theme } = PACKS[0]!;
  const draw = (values: Record<string, Value>): FrameNode[] =>
    frameIn(
      manifest,
      {
        name: 'info',
        values: { 'progress.total': 1000, 'player.name': 'example name', ...values },
      },
      theme,
    );

  it('draws the icons 18 high, as wide as their pictures, in place of the mods’ tags', () => {
    const nodes = draw({
      'player.country': 'JP',
      'player.globalRank': 1234,
      'play.hasModIcons': true,
      'play.modList': [icon('HD'), icon('DT', 1), { acronym: 'CL' }],
    });
    const pictures = find(nodes, 'mod-icon');
    expect(pictures.map((node) => [node.width, node.height])).toEqual([
      [18 * WIDE, 18],
      [18, 18],
    ]);
    // The mod without an icon is the plain look's tag.
    expect(find(nodes, 'mod-line')).toHaveLength(1);
    expect(find(nodes, 'mods')).toHaveLength(0);
    expect(find(nodes, 'rank')).toHaveLength(0);
    expect(find(nodes, 'rank-line')).toHaveLength(1);
    // One after the other: the icons keep their order.
    const slots = find(nodes, 'mod-slot');
    expect(slots.map((slot) => slot.x)).toEqual(
      [...slots.map((slot) => slot.x)].sort((a, b) => a - b),
    );
  });

  it.each([true, false])('writes a speed of the play’s own after its mod (icons: %s)', (icons) => {
    const list = ['HD', 'DT', 'HR'].map((mod) => (icons ? icon(mod) : { acronym: mod }));
    const values = {
      'player.country': 'JP',
      'player.globalRank': 123_456,
      'play.hasModIcons': icons,
      'play.modList': list,
      'rate.normal': 1.5,
    };
    const nodes = draw({ ...values, rate: 1.15 });
    const marks = find(nodes, 'one-slot');
    expect(marks.map((mark) => find([mark], 'mod-speed').length)).toEqual([0, 1, 0]);
    const [speed] = find(nodes, 'mod-speed');
    expect(speed).toMatchObject({ type: 'text', text: '1.15×' });
    expect(marks[1]!.x + marks[1]!.width).toBeLessThanOrEqual(marks[2]!.x);
    // The line, with the rank after the mods, ends inside the 300 px box it starts at 76 of.
    const [line] = find(nodes, 'details-icons');
    expect(line!.scaleX).toBeLessThan(1);
    expect(76 + line!.width * line!.scaleX).toBeLessThanOrEqual(300);
    expect(find(line!.type === 'group' ? line!.children : [], 'rank-line')).toHaveLength(1);
    expect(find(draw({ ...values, rate: 1.5 }), 'mod-speed')).toHaveLength(0);
  });

  it('draws the line smaller as a whole when its icons do not fit the box', () => {
    const wide = ['HD', 'DT', 'HR', 'FL', 'SD', 'NF'].map((mod) => icon(mod, 2.1));
    const nodes = draw({
      'player.country': 'JP',
      'player.globalRank': 1234,
      'play.hasModIcons': true,
      'play.modList': wide,
    });
    const [line] = find(nodes, 'details-icons');
    expect(line!.scaleX).toBeLessThan(1);
    // 300 wide box, the text starts at 76: the line ends inside it.
    expect(76 + line!.width * line!.scaleX).toBeLessThanOrEqual(300);
    // One short icon fits as it is.
    const few = draw({
      'player.country': 'JP',
      'play.hasModIcons': true,
      'play.modList': [icon('HD', 1)],
    });
    expect(find(few, 'details-icons')[0]!.scaleX).toBe(1);
  });

  it('draws the tags of the plain look when the play’s mods are not icons', () => {
    const nodes = draw({
      'player.country': 'JP',
      'player.globalRank': 1234,
      'play.hasModIcons': false,
      'play.modList': [{ acronym: 'HD' }, { acronym: 'DT' }],
    });
    expect(find(nodes, 'mod-icon')).toHaveLength(0);
    expect(find(nodes, 'details-icons')).toHaveLength(0);
    expect(find(nodes, 'mod')).toHaveLength(2);
  });

  it('draws at most six mods as icons', () => {
    const nodes = draw({
      'play.hasModIcons': true,
      'play.modList': ['HD', 'DT', 'HR', 'FL', 'SO', 'NF', 'EZ'].map((mod) => icon(mod)),
    });
    expect(find(nodes, 'mod-icon')).toHaveLength(6);
  });
});

describe('the avatar leaderboard’s combo line', () => {
  const manifest = BUILTIN_PACKS.find(
    (entry) => entry.manifest.id === 'builtin:leaderboard.avatar',
  )!.manifest;
  const normal = PACK_STATES.find((state) => state.name === 'normal')!;

  function drawn(modIcons: boolean): FrameNode[] {
    const { rows, rowMods } = boardOf(manifest, [
      modIcons ? [icon('HD'), icon('DT')] : [{ acronym: 'HD' }, { acronym: 'DT' }],
      [],
      [],
      [],
    ]);
    return frameIn(
      manifest,
      { ...normal, values: { 'leaderboard.rows': rows, 'leaderboard.rowMods': rowMods } },
      CLASSIC_THEME,
    );
  }

  it('ends the combo and draws the icons after it, instead of writing “· HDDT”', () => {
    const nodes = drawn(true);
    const [stats] = find(nodes, 'stats-icons');
    expect(stats).toBeDefined();
    const pictures = find([stats!], 'mod-icon');
    expect(pictures).toHaveLength(2);
    expect(pictures.every((picture) => picture.height === 14)).toBe(true);
    const combo = find([stats!], 'stats-combo')[0]!;
    expect(combo.type === 'text' && combo.text).not.toContain('·');
    // The line of text with the mods written is not drawn for this row.
    const first = find(nodes, 'row')[0] ?? nodes[0]!;
    expect(find([first], 'stats')).toHaveLength(0);
  });

  it('writes the mods after the combo, as before, when they are not icons', () => {
    const nodes = drawn(false);
    expect(find(nodes, 'stats-icons')).toHaveLength(0);
    const [stats] = find(nodes, 'stats');
    expect(stats!.type === 'text' && stats!.text).toContain('· HDDT');
  });
});
