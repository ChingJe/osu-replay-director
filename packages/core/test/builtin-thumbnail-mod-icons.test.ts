/**
 * The mods row of the five thumbnail styles: its height is the option `Mods size` (52 before the
 * option existed, 72 for a new thumbnail), the badges and the icons of the thumbnail's skin are
 * as high as the row, a row wider than its room is drawn smaller as a whole, and a mod written
 * with its rate stays a badge.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import {
  NAME_X,
  PP_RIGHT,
  THUMBNAIL_BY_LOOK,
} from '../src/style-packs/builtin/thumbnails/thumbnail-sets.ts';
import { LOOK_IDS } from '../src/theme/looks.ts';
import { modIconRef } from '../src/style-packs/run/mod-icon-items.ts';
import type { ModIconLookup } from '../src/style-packs/run/mod-icon-items.ts';
import type { FrameNode, GroupFrame, TextFrame } from '../src/style-packs/run/frame-types.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { defaultOptions } from '../src/styles/option-schema.ts';
import { IDENTITY, compose, corners, own } from '../../../test-support/frame-affine.ts';
import { find, thumbnailFrame } from './thumbnail-pack-fixtures.ts';
import { WEBSITE_VALUES, played } from './thumbnail-states.ts';

const SETS: readonly StylePackManifest[] = LOOK_IDS.map((id) => THUMBNAIL_BY_LOOK[id]);

/** The width of an icon over its height. */
const WIDE = 1.3;
/** Where the mods row starts and how much room it has to the right: from the name plate to the pp's edge. */
const ROOM_LEFT = NAME_X;
const ROOM = PP_RIGHT - ROOM_LEFT;

/** A skin with an icon for each mod but `HR` and `CL`, whatever else is asked (also a mod written with a rate). */
const SKIN: ModIconLookup = (acronym) =>
  acronym === 'HR' || acronym === 'CL'
    ? null
    : { image: modIconRef('skin:a', acronym), aspect: WIDE };

/** The box `[x0, y0, x1, y1]` of every node `id` of `nodes`, in the thumbnail's pixels (the row's scale counted). */
function boxesOf(
  nodes: readonly FrameNode[],
  id: string,
  map = IDENTITY,
): [number, number, number, number][] {
  return nodes.flatMap((node) => {
    const here = compose(map, own(node));
    const found: [number, number, number, number][] =
      node.id === id
        ? [
            corners(here, [
              [0, 0],
              [node.width, 0],
              [node.width, node.height],
              [0, node.height],
            ]),
          ]
        : [];
    return node.type === 'group' ? [...found, ...boxesOf(node.children, id, here)] : found;
  });
}

/** The texts of every node `id` of `nodes`. */
function textsOf(nodes: readonly FrameNode[], id: string): string[] {
  return nodes.flatMap((node) => [
    ...(node.id === id ? [(node as TextFrame).text] : []),
    ...(node.type === 'group' ? textsOf(node.children, id) : []),
  ]);
}

const high = (box: readonly number[]): number => box[3]! - box[1]!;
const wide = (box: readonly number[]): number => box[2]! - box[0]!;

function frameFor(
  set: StylePackManifest,
  mods: string,
  options: Record<string, unknown> = {},
  icons: ModIconLookup | null = null,
): FrameNode[] {
  return thumbnailFrame(
    set,
    options,
    played(0, 0, { ...WEBSITE_VALUES, mods }),
    {},
    {},
    undefined,
    icons,
  );
}

/**
 * The plates of the badges, whole (a leaning plate is its body between two triangles, in a group
 * of its own): at the old height a plate is `mod`, otherwise `mod-badge`.
 */
const badgeBoxes = (frame: FrameNode[]): [number, number, number, number][] => {
  for (const id of ['mod-lean', 'mod', 'mod-badge-lean', 'mod-badge']) {
    const found = boxesOf(frame, id);
    if (found.length > 0) return found;
  }
  return [];
};

describe.each(SETS.map((set) => [set.id, set] as const))('%s mods row', (_id, set) => {
  it('has the option Mods size, 40 to 96, at 52 (what it drew before) unless chosen', () => {
    const option = BUILTIN_STYLES.get(set.id)!.options.find((entry) => entry.key === 'modsSize')!;
    expect(option).toMatchObject({ kind: 'number', label: 'Mods size', min: 40, max: 96 });
    expect(defaultOptions(BUILTIN_STYLES.get(set.id)!.options).modsSize).toBe(52);
  });

  it('draws the badges 52 high by default and as high as Mods size when it is set', () => {
    for (const [size, expected] of [
      [undefined, 52],
      [52, 52],
      [40, 40],
      [72, 72],
      [96, 96],
    ] as const) {
      const frame = frameFor(set, 'HD', size === undefined ? {} : { modsSize: size });
      const plates = badgeBoxes(frame);
      expect(plates, `size ${size}`).toHaveLength(1);
      expect(high(plates[0]!), `size ${size}`).toBeCloseTo(expected, 6);
    }
  });

  it('writes a badge at 72 with a text of 42 and room of 19 at each side', () => {
    const frame = frameFor(set, 'HD', { modsSize: 72 });
    const texts = boxesOf(frame, 'mod-badge-text');
    expect(texts).toHaveLength(1);
    // A text 42 high (a line of its own size), the plate 72 high and 19 wider at each side.
    expect(high(texts[0]!)).toBeCloseTo(42, 6);
    const [plate] = badgeBoxes(frame);
    expect(high(plate!)).toBeCloseTo(72, 6);
    // The room at the plate's side is 19 (a leaning plate counts its slanted end in it).
    expect(texts[0]![0] - plate![0]).toBeCloseTo(19, 6);
  });

  it('shrinks seven mods at 72 into the room, six places with the last saying +2', () => {
    const frame = frameFor(set, 'HDDTHRFLSDSOEZ', { modsSize: 72 });
    const plates = badgeBoxes(frame);
    expect(plates).toHaveLength(6);
    const left = Math.min(...plates.map((box) => box[0]));
    const right = Math.max(...plates.map((box) => box[2]));
    expect(right - left).toBeLessThanOrEqual(ROOM + 1e-6);
    // The last place is the plate of the rest, and the row is drawn smaller as a whole to fit.
    expect(textsOf(frame, 'mod-badge-text')).toEqual(['HD', 'DT', 'HR', 'FL', 'SD', '+2']);
    const row = find(frame, 'mods-fit') as GroupFrame;
    expect(row.scaleX).toBeLessThan(1);
    expect(row.scaleX).toBeCloseTo(row.scaleY, 9);
  });

  it('draws the skin’s icons as high as the row, as wide as their picture, four of them in the room', () => {
    const frame = frameFor(set, 'HDDTFLSD', { modsSize: 72 }, SKIN);
    const icons = boxesOf(frame, 'mod-icon');
    expect(icons).toHaveLength(4);
    for (const box of icons) {
      expect(high(box)).toBeCloseTo(72, 6);
      expect(wide(box)).toBeCloseTo(72 * WIDE, 6);
    }
    expect(
      Math.max(...icons.map((box) => box[2])) - Math.min(...icons.map((box) => box[0])),
    ).toBeLessThanOrEqual(ROOM + 1e-6);
    // No badge for a mod that has an icon.
    expect(badgeBoxes(frame)).toHaveLength(0);
  });

  it.each([40, 52, 72, 96])(
    'keeps six icons of the widest picture (2.1) inside the room at Mods size %i',
    (size) => {
      const widest: ModIconLookup = (acronym) => ({
        image: modIconRef('skin:a', acronym),
        aspect: 2.1,
      });
      const frame = frameFor(set, 'HDDTFLSDSOEZ', { modsSize: size }, widest);
      const icons = boxesOf(frame, 'mod-icon');
      expect(icons).toHaveLength(6);
      const left = Math.min(...icons.map((box) => box[0]));
      const right = Math.max(...icons.map((box) => box[2]));
      // The room ends at the pp's edge, so the row ends before the canvas does.
      expect(right - left).toBeLessThanOrEqual(ROOM + 1e-6);
      expect(right).toBeLessThanOrEqual(ROOM_LEFT + ROOM + 1e-6);
    },
  );

  it('draws up to three text badges at 52 as before: no shrinking form without icons', () => {
    for (const mods of ['HD', 'HDDT', 'HDDTHR']) {
      const frame = frameFor(set, mods, {});
      expect(find(frame, 'mods-fit'), mods).toBeUndefined();
      expect(find(frame, 'mods'), mods).toBeDefined();
    }
  });

  it('draws four or more text badges at 52 in the row that shrinks to its room', () => {
    const frame = frameFor(set, 'HDDTHRFLSDSO', {});
    expect(find(frame, 'mods')).toBeUndefined();
    expect(find(frame, 'mods-fit')).toBeDefined();
    expect(badgeBoxes(frame)).toHaveLength(6);
  });

  it('draws the icons 52 high at the default size, and a mod with no icon as a badge as high', () => {
    const frame = frameFor(set, 'HDHR', {}, SKIN);
    const icons = boxesOf(frame, 'mod-icon');
    expect(icons).toHaveLength(1);
    expect(high(icons[0]!)).toBeCloseTo(52, 6);
    const badges = badgeBoxes(frame);
    expect(badges).toHaveLength(1);
    expect(high(badges[0]!)).toBeCloseTo(52, 6);
  });

  it('draws a mod written with its rate as a badge, even when the skin has the mod', () => {
    const frame = frameFor(set, 'HDDT(1.3x)', { modsSize: 72 }, SKIN);
    expect(boxesOf(frame, 'mod-icon')).toHaveLength(1);
    expect(textsOf(frame, 'mod-badge-text')).toEqual(['DT(1.3x)']);
  });

  it('draws the +N plate, not an icon, in the last place of a row with more mods than places', () => {
    const frame = frameFor(set, 'HDDTHRFLSDSOEZ', { modsSize: 72 }, SKIN);
    // Five icons (HR has none: a badge) and the plate of the rest.
    expect(boxesOf(frame, 'mod-icon').length + badgeBoxes(frame).length).toBe(6);
    expect(boxesOf(frame, 'mod-icon').length).toBeLessThanOrEqual(5);
  });
});
