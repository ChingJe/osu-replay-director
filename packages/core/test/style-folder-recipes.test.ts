/**
 * The recipes of `GUIDE.md` do what their text says: each is drawn as a frame with the made-up
 * values a style meets, and the places of its parts are measured.
 */
import { describe, expect, it } from 'vitest';
import { guideText, recipeStyle } from '../src/style-folders/guide.ts';
import { RECIPES } from '../src/style-folders/guide-recipes.ts';
import type { Recipe } from '../src/style-folders/guide-recipes.ts';
import { LAYOUT_BOXES } from '../src/style-packs/builtin/sets/geometry.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Value } from '../src/style-packs/run/values.ts';
import { validateStylePack } from '../src/style-packs/validate.ts';
import { frameOf } from './style-pack-run-fixtures.ts';

const THEME = Object.fromEntries(
  ['text', 'muted', 'accent', 'surfaceSolid'].map((name) => [
    `theme.${name}`,
    colourOfHex('#336699')!,
  ]),
);

function recipe(title: string): Recipe {
  const found = RECIPES.find((entry) => entry.title.startsWith(title));
  if (found === undefined) throw new Error(`no recipe "${title}"`);
  return found;
}

/** The drawn nodes of `recipe`'s style with `values`, by id. */
function drawn(of: Recipe, values: Record<string, Value>): Map<string, FrameNode> {
  const checked = validateStylePack(recipeStyle(of), ['style.json']);
  if (!checked.ok) throw new Error(checked.errors[0]!.message);
  const nodes = new Map<string, FrameNode>();
  const walk = (list: readonly FrameNode[]): void => {
    for (const node of list) {
      if (node.id !== null) nodes.set(node.id, node);
      if (node.type === 'group') walk(node.children);
    }
  };
  walk(frameOf(checked.pack.manifest, { values, theme: THEME }));
  return nodes;
}

function node<T extends FrameNode['type']>(
  nodes: Map<string, FrameNode>,
  id: string,
  type: T,
): Extract<FrameNode, { type: T }> {
  const found = nodes.get(id);
  expect(found?.type, id).toBe(type);
  return found as Extract<FrameNode, { type: T }>;
}

describe('the recipes of the guide', () => {
  it('are on the page as they are checked and drawn', () => {
    const guide = guideText('style');
    for (const entry of RECIPES) {
      expect(guide).toContain(`### ${entry.title}`);
      expect(guide).toContain(JSON.stringify(entry.parts, null, 2));
    }
  });

  it('put the number right before its unit and the pair against the right edge, at any width', () => {
    const of = recipe('A number with a smaller unit');
    for (const pp of [7, 515.4, 1234.5]) {
      const nodes = drawn(of, { pp });
      const number = node(nodes, 'pp-number', 'text');
      const unit = node(nodes, 'pp-unit', 'text');
      expect(number.x + number.textWidth + 4, `pp ${pp}`).toBeCloseTo(unit.x);
      expect(unit.x + unit.textWidth, `pp ${pp}`).toBeCloseTo(of.box.width);
      expect(unit.y).toBe(number.y);
    }
  });

  it('fit the plate with cut corners to its text, its ends one pixel over the middle', () => {
    const of = recipe('A plate with cut corners');
    const widths: number[] = [];
    for (const combo of [7, 12345]) {
      const nodes = drawn(of, { combo });
      const start = node(nodes, 'chip-start', 'polygon');
      const middle = node(nodes, 'chip-middle', 'group');
      const end = node(nodes, 'chip-end', 'polygon');
      const text = node(nodes, 'chip-text', 'text');
      expect(middle.width).toBeCloseTo(text.textWidth + 8);
      expect(middle.height).toBe(24);
      expect(start.x + start.width - middle.x).toBeCloseTo(1);
      expect(middle.x + middle.width - end.x).toBeCloseTo(1);
      expect(end.x + end.width).toBeCloseTo(of.box.width);
      widths.push(middle.width);
    }
    expect(widths[1]).toBeGreaterThan(widths[0]!);
  });

  it('turn the clip into a diamond across the box and fill it with the straightened picture', () => {
    const picture: Value = { kind: 'image', source: 'pack', id: 'any' };
    const nodes = drawn(recipe('A picture clipped to a diamond'), {
      'beatmap.background': picture,
    });
    const clip = node(nodes, 'diamond', 'group');
    const inner = node(nodes, 'diamond-picture', 'group');
    expect(clip).toMatchObject({ clip: true, rotation: 45, width: clip.height });
    // The diamond reaches from corner to corner of the box's 120.
    expect(clip.x + clip.width / 2 - (clip.width * Math.SQRT2) / 2).toBeGreaterThanOrEqual(0);
    expect(clip.x + clip.width / 2 + (clip.width * Math.SQRT2) / 2).toBeLessThanOrEqual(120);
    expect(inner.rotation).toBe(-45);
    expect(inner.x + inner.width / 2).toBeCloseTo(clip.width / 2);
    expect(inner.y + inner.height / 2).toBeCloseTo(clip.height / 2);
    expect(Math.min(inner.width, inner.height)).toBeGreaterThanOrEqual(clip.width * Math.SQRT2);
    expect(nodes.get('diamond-image')?.type).toBe('image');
  });

  it('show a value beside its label while it is narrow, and under it once it is wide', () => {
    const of = recipe('A value that goes to the next line');
    const narrow = drawn(of, { pp: 515.4 });
    expect([narrow.has('pp-beside'), narrow.has('pp-under')]).toEqual([true, false]);
    const wide = drawn(of, { pp: 1234.5 });
    expect([wide.has('pp-beside'), wide.has('pp-under')]).toEqual([false, true]);
    const label = node(wide, 'pp-label', 'text');
    expect(node(wide, 'pp-under', 'text').y).toBeGreaterThan(label.y);
  });

  it('keep the frame round the plate and the mark at its bottom edge as the name grows', () => {
    const of = recipe('A frame and a mark');
    const sizes: number[] = [];
    // The last name is wider than the name's maxWidth.
    for (const name of ['Ann', 'AVeryLongNameOk', 'W'.repeat(60)]) {
      const nodes = drawn(of, { 'player.name': name });
      const frame = node(nodes, 'frame', 'group');
      const plate = node(nodes, 'frame-plate', 'group');
      const edge = node(nodes, 'frame-edge', 'rect');
      const mark = node(nodes, 'frame-mark', 'group');
      const text = node(nodes, 'frame-name', 'text');
      expect(plate.width).toBeCloseTo(text.textWidth + 20);
      expect([edge.width, edge.height]).toEqual([plate.width + 6, plate.height + 6]);
      const notch = node(nodes, 'frame-notch', 'polygon');
      expect(mark.y).toBe(frame.height);
      expect(frame.x).toBeGreaterThanOrEqual(0);
      expect(frame.x + frame.width, name).toBeLessThanOrEqual(of.box.width);
      const notchX = frame.x + mark.x + notch.x;
      const notchY = frame.y + mark.y + notch.y;
      for (let at = 0; at < notch.points.length; at += 2) {
        expect(notchX + notch.points[at]!, name).toBeLessThanOrEqual(of.box.width);
        expect(notchY + notch.points[at + 1]!, name).toBeLessThanOrEqual(of.box.height);
      }
      sizes.push(frame.width);
    }
    expect(sizes[1]).toBeGreaterThan(sizes[0]!);
    expect(sizes[2]).toBeGreaterThan(sizes[1]!);
  });

  it('tell a look folder, and only a look folder, where its mods element goes', () => {
    const box = LAYOUT_BOXES.mods;
    const place = `"mods": { "box": { "x": ${box.x}, "y": ${box.y}, "width": ${box.width}, "height": ${box.height} } }`;
    expect(guideText('look')).toContain(place);
    expect(guideText('look')).toContain('--from builtin:mods.arc');
    expect(guideText('style')).not.toContain('### Add the mods element');
  });
});
