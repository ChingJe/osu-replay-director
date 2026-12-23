/**
 * The mods element of the four sets: a mark for each mod of the play in the order the game
 * lists them, the speed after its mod when the speed mod runs at a rate of its own, nothing for a
 * play with no mods, the row kept at the end of its box the alignment names, a skin's icons when
 * the clip chose a skin, and the whole row drawn smaller (never cut, never stretched) when the
 * box is too narrow for it.
 */
import { describe, expect, it } from 'vitest';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { SET_BOXES } from '../src/style-packs/builtin/sets/geometry.ts';
import { modIconRef } from '../src/style-packs/run/mod-icon-items.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import type { Item, Value } from '../src/style-packs/run/values.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { outline } from './set-pack-outline.ts';
import { checkedPacks, frameIn } from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';

const PACKS = checkedPacks().filter(({ manifest }) => manifest.type === 'mods');
const BOX = SET_BOXES.mods;

/**
 * The looks whose marks are not a text with a plate of its own: writing alone (Hairline, Visor) or a
 * group of polygons (Facet).
 */
const PLATE_IN_GROUP = ['builtin:mods.hairline', 'builtin:mods.visor', 'builtin:mods.facet'];

/** A mod of the play without an icon, and one the skin has an icon for. */
const plain = (acronym: string): Item => ({ acronym });
const withIcon = (acronym: string, aspect = 22 / 17): Item => ({
  acronym,
  icon: modIconRef('skin:a', acronym),
  'icon.aspect': aspect,
});

interface Play {
  readonly mods: readonly Item[];
  readonly rate?: number;
  readonly normal?: number;
  readonly icons?: boolean;
  readonly params?: Record<string, Value>;
  readonly box?: { width: number; height: number };
}

/** The frame of a pack for a play of `play`: its mods, its rate and the rate its speed mod normally has. */
function drawn(
  entry: (typeof PACKS)[number],
  play: Play,
  theme: Readonly<ComponentTheme> = entry.theme,
  measurer?: PackState['measurer'],
): FrameNode[] {
  return frameIn(
    entry.manifest,
    {
      name: 'mods',
      values: {
        'play.modList': [...play.mods],
        rate: play.rate ?? 1,
        'rate.normal': play.normal ?? 1,
        'play.hasModIcons': play.icons === true,
      },
      ...(play.params === undefined ? {} : { params: play.params }),
      ...(play.box === undefined ? {} : { box: play.box }),
      ...(measurer === undefined ? {} : { measurer }),
    },
    theme,
  );
}

interface Placed {
  readonly node: FrameNode;
  /** The edges of the node as drawn, in the frame's pixels. */
  readonly left: number;
  readonly right: number;
}

/** Every node of `nodes` for which `keep` holds, with its edges as drawn (groups' places and scales applied). */
function placed(nodes: readonly FrameNode[], keep: (node: FrameNode) => boolean): Placed[] {
  const found: Placed[] = [];
  const walk = (list: readonly FrameNode[], left: number, scale: number): void => {
    for (const node of list) {
      const [moveX] = node.translate ?? [0, 0];
      const x = left + (node.x + moveX + node.originX * (1 - node.scaleX)) * scale;
      const own = scale * node.scaleX;
      if (keep(node)) {
        const width = node.type === 'text' ? node.textWidth : node.width;
        found.push({ node, left: x, right: x + width * own });
      }
      if (node.type === 'group') walk(node.children, x, own);
    }
  };
  walk(nodes, 0, 1);
  return found;
}

/** The marks of a row with a speed in it have ids of their own (`own-`), and are the same marks. */
const byId = (pattern: RegExp) => (node: FrameNode) =>
  node.id !== null && pattern.test(node.id.replace(/^own/, 'mod'));

/** The texts of `nodes` whose id matches `pattern`. */
function texts(nodes: readonly FrameNode[], pattern: RegExp): string[] {
  return placed(nodes, byId(pattern)).flatMap(({ node }) =>
    node.type === 'text' ? [node.text] : [],
  );
}

/** The marks of the mods and the speed as drawn: where the row starts and ends. */
function extent(nodes: readonly FrameNode[]): { left: number; right: number } {
  const marks = placed(nodes, byId(/^(mod|speed)-(left|center|right)-plain$/));
  expect(marks.length).toBeGreaterThan(0);
  return {
    left: Math.min(...marks.map((mark) => mark.left)),
    right: Math.max(...marks.map((mark) => mark.right)),
  };
}

describe('the mods element', () => {
  it('has a pack in each of the six sets, in the right column above the keys', () => {
    expect(PACKS.map(({ manifest }) => manifest.id)).toEqual([
      'builtin:mods.arc',
      'builtin:mods.block',
      'builtin:mods.hairline',
      'builtin:mods.arcade',
      'builtin:mods.riso',
      'builtin:mods.visor',
      'builtin:mods.facet',
    ]);
    expect(SET_BOXES.mods).toEqual({ x: 1604, y: 206, width: 296, height: 40 });
    for (const { manifest } of PACKS) {
      expect(manifest.box).toMatchObject({ width: 296, height: 40, resize: 'fill' });
      expect(manifest.place).toEqual({ x: 1604, y: 206 });
    }
  });

  describe.each(PACKS.map((entry) => [entry.manifest.id, entry] as const))('%s', (_id, entry) => {
    it('draws a mark for each mod, in the order of the list, and the speed after its mod', () => {
      const frame = drawn(entry, {
        mods: [plain('HD'), plain('DT')],
        rate: 1.3,
        normal: 1.5,
      });
      expect(texts(frame, /^mod-text-right-plain$/)).toEqual(['HD', 'DT']);
      expect(texts(frame, /^speed-text-right-plain$/)).toEqual(['1.30×']);
      // The speed is after the last mod.
      const marks = placed(frame, byId(/^(mod|speed)-right-plain$/));
      const lefts = marks.map((mark) => mark.left);
      expect(lefts).toEqual([...lefts].sort((a, b) => a - b));
      expect(marks).toHaveLength(3);
    });

    it.each(['plain', 'icons'])('writes the speed between its mod and the next: %s', (row) => {
      const frame = drawn(entry, {
        mods: ['HD', 'DT', 'HR'].map((mod) => (row === 'icons' ? withIcon(mod) : plain(mod))),
        icons: row === 'icons',
        rate: 1.15,
        normal: 1.5,
      });
      const marks = placed(frame, byId(new RegExp(`^(mod|speed)-right-${row}$`)));
      expect(marks.map(({ node }) => node.id!.startsWith('speed'))).toEqual([
        false,
        false,
        true,
        false,
      ]);
      for (const [at, mark] of marks.entries()) {
        if (at > 0) expect(mark.left).toBeGreaterThanOrEqual(marks[at - 1]!.right - 1e-6);
      }
      expect(marks.at(-1)!.right).toBeLessThanOrEqual(BOX.width + 1e-6);
    });

    it('writes no speed for the usual 1.5 of DT or 0.75 of HT, or with the option off', () => {
      const speed = (play: Play) => texts(drawn(entry, play), /^speed-text/);
      expect(speed({ mods: [plain('DT')], rate: 1.5, normal: 1.5 })).toEqual([]);
      expect(speed({ mods: [plain('NC')], rate: 1.5, normal: 1.5 })).toEqual([]);
      expect(speed({ mods: [plain('HT')], rate: 0.75, normal: 0.75 })).toEqual([]);
      expect(speed({ mods: [plain('HD')], rate: 1, normal: 1 })).toEqual([]);
      expect(
        speed({ mods: [plain('DT')], rate: 1.3, normal: 1.5, params: { speed: false } }),
      ).toEqual([]);
      // The rate has two decimals whatever it is.
      expect(speed({ mods: [plain('DT')], rate: 1.25, normal: 1.5 })).toEqual(['1.25×']);
      expect(speed({ mods: [plain('HT')], rate: 0.6, normal: 0.75 })).toEqual(['0.60×']);
      expect(speed({ mods: [plain('DT')], rate: 2, normal: 1.5 })).toEqual(['2.00×']);
    });

    it('draws nothing for a play with no mods, and writes no NM', () => {
      // The frame is the empty group the pack of a set always has, with nothing in it.
      const leaves = (nodes: readonly FrameNode[]): FrameNode[] =>
        nodes.flatMap((node) => (node.type === 'group' ? leaves(node.children) : [node]));
      expect(leaves(drawn(entry, { mods: [] }))).toEqual([]);
      expect(leaves(drawn(entry, { mods: [], rate: 1.3, normal: 1.5 }))).toEqual([]);
      const none = frameIn(
        entry.manifest,
        { name: 'no-list', values: { 'play.modList': null } },
        entry.theme,
      );
      expect(leaves(none)).toEqual([]);
      expect(leaves(drawn(entry, { mods: [plain('HD')] })).length).toBeGreaterThan(0);
    });

    it('draws only the mods of the list it is given: Classic of a stable play is not in it', () => {
      // The list is the one of `play.modList`, which leaves Classic out of a stable play.
      const frame = drawn(entry, { mods: [plain('HD'), plain('DT')] });
      expect(texts(frame, /^mod-text/)).toEqual(['HD', 'DT']);
    });

    it('keeps the end of the box the alignment names whatever the number of mods', () => {
      const lists = [
        [plain('HD')],
        [plain('HD'), plain('DT')],
        [plain('HD'), plain('DT'), plain('HR'), plain('FL')],
      ];
      const edges = (align: string) =>
        lists.map((mods) => extent(drawn(entry, { mods, params: { align } })));
      for (const { left } of edges('left')) expect(left).toBeCloseTo(0, 6);
      for (const { right } of edges('right')) expect(right).toBeCloseTo(BOX.width, 6);
      for (const { left, right } of edges('center')) {
        expect((left + right) / 2).toBeCloseTo(BOX.width / 2, 6);
      }
      // Right is the default.
      const standard = extent(drawn(entry, { mods: lists[0]! }));
      expect(standard.right).toBeCloseTo(BOX.width, 6);
      // The speed stands in the row: the end is the speed's, not the last mod's.
      const fast = extent(
        drawn(entry, { mods: lists[1]!, rate: 1.3, normal: 1.5, params: { align: 'right' } }),
      );
      expect(fast.right).toBeCloseTo(BOX.width, 6);
      const slow = extent(
        drawn(entry, { mods: lists[1]!, rate: 1.3, normal: 1.5, params: { align: 'left' } }),
      );
      expect(slow.left).toBeCloseTo(0, 6);
    });

    it('draws a skin’s icon for each mod that has one and a badge for each that has none', () => {
      const frame = drawn(entry, {
        mods: [withIcon('HD'), plain('CL'), withIcon('DT')],
        icons: true,
        rate: 1.3,
        normal: 1.5,
      });
      const pictures = placed(frame, byId(/^mod-icon-right-icons$/));
      expect(pictures).toHaveLength(2);
      const badges = placed(frame, byId(/^mod-badge-text-right-icons$/));
      expect(badges.map(({ node }) => (node.type === 'text' ? node.text : null))).toEqual(['CL']);
      expect(texts(frame, /^speed-text-right-icons$/)).toEqual(['1.30×']);
      // No plate of text is drawn beside the icons.
      expect(texts(frame, /^mod-text/)).toEqual([]);
      // The mark of text is the same as before once the icons are off again.
      const before = drawn(entry, { mods: [plain('HD'), plain('CL')] });
      const after = drawn(entry, { mods: [withIcon('HD'), plain('CL')], icons: false });
      expect(outline(after)).toBe(outline(before));
    });

    it('lays the icons over each other when they do not fit, then draws them smaller as a whole', () => {
      const six = ['HD', 'DT', 'HR', 'FL', 'SD', 'NF'].map((acronym) => withIcon(acronym));
      const frame = drawn(entry, { mods: six, icons: true });
      const slots = placed(frame, byId(/^mod-right-icons$/));
      expect(slots).toHaveLength(6);
      const row = placed(frame, byId(/^mod-icons-row-right-icons$/))[0]!;
      // Six icons of 36 px are 280 px wide: they fit the 296 px box side by side.
      expect(row.right - row.left).toBeLessThanOrEqual(BOX.width + 1e-6);
      const eight = ['HD', 'DT', 'HR', 'FL', 'SD', 'NF', 'EZ', 'SO'].map((acronym) =>
        withIcon(acronym),
      );
      const crowded = drawn(entry, { mods: eight, icons: true });
      const rowOfEight = placed(crowded, byId(/^mod-icons-row-right-icons$/))[0]!;
      expect(rowOfEight.right - rowOfEight.left).toBeLessThanOrEqual(BOX.width + 1e-6);
      const slotsOfEight = placed(crowded, byId(/^mod-right-icons$/));
      // The later ones are over the one before: less than a whole icon apart.
      const apart = slotsOfEight[1]!.left - slotsOfEight[0]!.left;
      const icon = placed(crowded, byId(/^mod-icon-right-icons$/))[0]!;
      expect(apart).toBeLessThan(icon.right - icon.left);
      // The row keeps the end of the box when it is drawn smaller.
      expect(rowOfEight.right).toBeCloseTo(BOX.width, 6);
    });

    it('draws every mod, the widest letter spacing and capitals inside the box, nothing over another', () => {
      const every = [
        'EZ',
        'NF',
        'HT',
        'DC',
        'HR',
        'SD',
        'PF',
        'DT',
        'NC',
        'HD',
        'FL',
        'BL',
        'ST',
        'AC',
        'TP',
        'DA',
        'CL',
        'RX',
        'AP',
        'SO',
        'TD',
        'MR',
        'AL',
        'SG',
        'CN',
        'TC',
        'FI',
        'WU',
        'WD',
        'SV2',
      ].map(plain);
      const spaced: ComponentTheme = {
        ...entry.theme,
        text: { ...entry.theme.text, letterSpacing: 0.5, uppercaseLabels: true },
      };
      for (const align of ['left', 'center', 'right']) {
        for (const measurer of [undefined, PESSIMISTIC_MEASURER]) {
          const frame = drawn(
            entry,
            { mods: every, rate: 1.37, normal: 1.5, params: { align } },
            spaced,
            measurer,
          );
          const { left, right } = extent(frame);
          expect(left).toBeGreaterThanOrEqual(-1e-6);
          expect(right).toBeLessThanOrEqual(BOX.width + 1e-6);
          const report = checkTextBoxes(frame, { width: BOX.width, height: BOX.height });
          expect(
            report.violations,
            `${align} ${measurer === undefined ? 'fixed' : 'wide'}`,
          ).toEqual([]);
        }
      }
    });

    it('is drawn at the scale the box’s height gives it, across the width of the box, and never stretched', () => {
      const play: Play = { mods: [plain('HD'), plain('DT')], rate: 1.3, normal: 1.5 };
      const natural = drawn(entry, play);
      const markOf = (frame: FrameNode[]) => placed(frame, byId(/^mod-text-right-plain$/));
      const baseline = markOf(natural);
      // Twice as high: twice the size, twice the space.
      const tall = drawn(entry, { ...play, box: { width: 592, height: 80 } });
      const talls = markOf(tall);
      const size = (frame: FrameNode[]) => {
        const text = placed(frame, byId(/^mod-text-right-plain$/))[0]!.node;
        return text.type === 'text' ? text.size : 0;
      };
      const scaleOf = (frame: FrameNode[]) => {
        const fit = frame.find((node) => node.id === 'fit');
        return fit === undefined ? [0, 0] : [fit.scaleX, fit.scaleY];
      };
      expect(scaleOf(natural)).toEqual([1, 1]);
      expect(scaleOf(tall)).toEqual([2, 2]);
      expect(size(tall)).toBe(size(natural));
      expect(talls[0]!.right - talls[0]!.left).toBeCloseTo(
        2 * (baseline[0]!.right - baseline[0]!.left),
        6,
      );
      // Wider: the same size, the row at the right end of the wider box.
      const wide = drawn(entry, { ...play, box: { width: 400, height: 40 } });
      expect(scaleOf(wide)).toEqual([1, 1]);
      expect(extent(wide).right).toBeCloseTo(400, 6);
      expect(extent(wide).right - extent(wide).left).toBeCloseTo(
        extent(natural).right - extent(natural).left,
        6,
      );
      // Narrower than the row: the row is drawn smaller as a whole, evenly, and keeps the box's end.
      const narrow = drawn(entry, { ...play, box: { width: 120, height: 40 } });
      expect(extent(narrow).right).toBeCloseTo(120, 6);
      expect(extent(narrow).left).toBeGreaterThanOrEqual(-1e-6);
      const small = placed(narrow, byId(/^fit-right-plain$/))[0]!;
      const group = small.node;
      expect(group.scaleX).toBeLessThan(1);
      expect(group.scaleX).toBeCloseTo(group.scaleY, 9);
    });
  });

  describe('spacing', () => {
    /** The ink of a text as drawn: its edges (a text's width is the letters' own; the test measurers add the spacing after the last one, so these tests run with none). */
    const ink = (nodes: readonly FrameNode[], pattern: RegExp) =>
      placed(nodes, byId(pattern)).map(({ left, right }) => ({ left, right }));

    for (const spacing of [0]) {
      it(`puts a rule in the middle of the space between two texts of Hairline (letter spacing ${spacing} em)`, () => {
        const entry = PACKS.find(({ manifest }) => manifest.id === 'builtin:mods.hairline')!;
        const theme = { ...entry.theme, text: { ...entry.theme.text, letterSpacing: spacing } };
        const frame = drawn(
          entry,
          { mods: [plain('HD'), plain('DT'), plain('HR')], rate: 1.3, normal: 1.5 },
          theme,
        );
        const texts = ink(frame, /^(mod|speed)-text-right-plain$/).sort((a, b) => a.left - b.left);
        const rules = placed(frame, byId(/^(mod|speed)-rule-right-plain$/)).sort(
          (a, b) => a.left - b.left,
        );
        // Two rules between the mods and one before the speed.
        expect(texts).toHaveLength(4);
        expect(rules).toHaveLength(3);
        for (const [at, rule] of rules.entries()) {
          const before = rule.left - texts[at]!.right;
          const after = texts[at + 1]!.left - rule.right;
          expect(before).toBeCloseTo(after, 6);
          expect(before).toBeGreaterThan(5);
        }
      });
    }

    it('keeps the end of the last text, with no letter spacing, at the end of the box', () => {
      for (const entry of PACKS) {
        for (const align of ['right', 'left'] as const) {
          const frame = drawn(entry, {
            mods: [plain('HD'), plain('DT')],
            rate: 1.3,
            normal: 1.5,
            params: { align },
          });
          const edge = extent(frame);
          // The speed's text is the last thing on the row; a plate or block behind it ends with it.
          const last = ink(frame, new RegExp(`^speed-text-${align}-plain$`))[0]!;
          if (align === 'right') {
            expect(Math.max(edge.right, last.right)).toBeCloseTo(BOX.width, 6);
          } else {
            expect(edge.left).toBeCloseTo(0, 6);
          }
        }
      }
    });

    it('ends a plate where its mark does, with the shadow on or off', () => {
      for (const entry of PACKS.filter(({ manifest }) => !PLATE_IN_GROUP.includes(manifest.id))) {
        for (const shadow of [true, false]) {
          const frame = drawn(entry, {
            mods: [plain('HD'), plain('DT')],
            params: { shadow },
          });
          const marks = placed(frame, byId(/^mod-right-plain$/));
          const texts = placed(frame, byId(/^mod-text-right-plain$/));
          for (const [at, mark] of marks.entries()) {
            const text = texts[at]!.node;
            if (text.type !== 'text' || text.plate === undefined) continue;
            const plateRight = texts[at]!.left + text.plate.x + text.plate.width;
            // A slanted plate's box is as wide as its top and bottom edges together.
            expect(plateRight, `${entry.manifest.id} mark ${at} shadow ${shadow}`).toBeCloseTo(
              mark.right,
              6,
            );
          }
        }
      }
    });

    it('ends the cut chip of Facet where its mark does, with the shadow on or off', () => {
      const entry = PACKS.find(({ manifest }) => manifest.id === 'builtin:mods.facet')!;
      for (const shadow of [true, false]) {
        const frame = drawn(entry, { mods: [plain('HD'), plain('DT')], params: { shadow } });
        const marks = placed(frame, byId(/^mod-right-plain$/));
        const caps = placed(frame, byId(/^mod-right-plain-right$/));
        expect(marks).toHaveLength(2);
        for (const [at, mark] of marks.entries()) {
          const { node, left } = caps[at]!;
          if (node.type !== 'polygon') throw new Error('the end of a chip is a polygon');
          const xs = node.points.filter((_, point) => point % 2 === 0);
          expect(left + Math.max(...xs), `mark ${at} shadow ${shadow}`).toBeCloseTo(mark.right, 6);
        }
      }
    });

    it('keeps the gaps of the row without icons round a badge that is first, in the middle or last', () => {
      for (const entry of PACKS.filter(({ manifest }) => !PLATE_IN_GROUP.includes(manifest.id))) {
        const mods = ['HD', 'HR', 'DT'];
        const play = { rate: 1.3, normal: 1.5 };
        const plainFrame = drawn(entry, { ...play, mods: mods.map(plain) });
        const iconFrame = drawn(entry, { ...play, mods: mods.map(plain), icons: true });
        // The outline of each plate and the left edge of the speed, in the row's own pixels.
        const plates = placed(plainFrame, byId(/^mod-text-right-plain$/)).map(({ node, left }) => {
          if (node.type !== 'text' || node.plate === undefined) throw new Error('no plate');
          return { left: left + node.plate.x, right: left + node.plate.x + node.plate.width };
        });
        const speedAt = placed(plainFrame, byId(/^speed-text-right-plain$/))[0]!.left;
        // A polygon's own outline (its box has no width of its own), a rectangle's box.
        const badges = placed(iconFrame, byId(/^mod-badge-plate-right-icons$/)).map(
          ({ node, left, right }) => {
            if (node.type !== 'polygon') return { left, right };
            const xs = node.points.filter((_, at) => at % 2 === 0);
            return { left: left + Math.min(...xs), right: left + Math.max(...xs) };
          },
        );
        const speedIcons = placed(iconFrame, byId(/^speed-text-right-icons$/))[0]!.left;
        expect(badges).toHaveLength(3);
        const gaps = (list: { left: number; right: number }[], speed: number): number[] => [
          ...[0, 1].map((at) => list[at + 1]!.left - list[at]!.right),
          speed - list[2]!.right,
        ];
        const want = gaps(plates, speedAt);
        const got = gaps(badges, speedIcons);
        for (const [at, gap] of got.entries()) {
          expect(gap, `${entry.manifest.id} gap ${at}`).toBeCloseTo(want[at]!, 6);
        }
      }
    });

    it('stands the icons side by side with the gap of the badges while they fit the box', () => {
      for (const entry of PACKS) {
        const frame = drawn(entry, {
          mods: [withIcon('HD', 2), plain('CL'), withIcon('DT', 2)],
          icons: true,
          rate: 1.3,
          normal: 1.5,
        });
        const items = placed(frame, byId(/^mod-right-icons$/)).sort((a, b) => a.left - b.left);
        expect(items).toHaveLength(3);
        const gaps = [0, 1].map((at) => items[at + 1]!.left - items[at]!.right);
        expect(gaps[0]).toBeCloseTo(gaps[1]!, 6);
        expect(gaps[0]).toBeGreaterThan(0);
        // A badge of a mod without an icon is made for the larger icons: wider than a sliver.
        expect(items[1]!.right - items[1]!.left).toBeGreaterThan(30);
      }
    });
  });
});
