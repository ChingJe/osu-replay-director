/**
 * The thumbnail editor's pure parts: text laid out in its width (wrapping, shrinking to fit),
 * the design's edits (add, duplicate, delete, order, resize by each kind of handle), the badge's
 * colours by status, the mods' layout and the unknown tokens' warning.
 */
import { describe, expect, it } from 'vitest';
import { newElement, newThumbnailDesign } from '@ord/core';
import type { ThumbnailDesign } from '@ord/core';
import type { BadgeElement, ModsElement, RectElement, TextElement } from '@ord/core';
import {
  addElement,
  addPicture,
  deleteElement,
  duplicateElement,
  findElement,
  moveInOrder,
  newName,
  resizeElement,
  updateElement,
  withPicture,
} from '../src/thumbnail/design-edit.ts';
import { layoutText } from '../src/thumbnail/render-text.ts';
import { badgeColours, modsLayout } from '../src/thumbnail/render-shapes.ts';
import type { Canvas2D } from '../src/thumbnail/paint.ts';
import { tokenWarning } from '../src/thumbnail/tokens.ts';

/** Every character is half the size wide. */
const measure = (text: string, size: number): number => text.length * size * 0.5;

const style = { size: 40, uppercase: false, fit: false, tracking: 0 };

describe('thumbnail text layout', () => {
  it('wraps words in the width, and keeps typed lines', () => {
    const layout = layoutText('one two three four', style, 200, measure);
    // 20 px a character: "one two" is 140, "one two three" 260.
    expect(layout.lines).toEqual(['one two', 'three four']);
    expect(layout.size).toBe(40);
    expect(layout.height).toBeCloseTo(2 * 40 * 1.12);
    expect(layoutText('a\nb', style, 200, measure).lines).toEqual(['a', 'b']);
  });

  it('shrinks one line too wide to fit, down to a floor', () => {
    const fit = { ...style, fit: true };
    const layout = layoutText('abcdefghij', fit, 100, measure);
    expect(layout.lines).toEqual(['abcdefghij']);
    expect(layout.size).toBeCloseTo(20);
    expect(layout.widths[0]).toBeCloseTo(100);
    expect(layoutText('a'.repeat(100), fit, 100, measure).size).toBeCloseTo(40 * 0.35);
    // Typed lines wrap as they are.
    expect(layoutText('abcdefghij\nx', fit, 100, measure).size).toBe(40);
  });

  it('keeps a line shrunk to fit on one line when its letters are spaced', () => {
    // As a canvas measures: the letters shrink with the size, the spacing between them does not.
    const spaced = (tracking: number) => ({
      style: { ...style, fit: true, tracking },
      measure: (text: string, size: number): number => text.length * (size * 0.5 + tracking),
    });
    for (const tracking of [1, 5, 10]) {
      for (let width = 330; width < 500; width += 7) {
        const { style: fit, measure: wide } = spaced(tracking);
        const layout = layoutText('one two three four', fit, width, wide);
        expect(layout.lines, `spacing ${tracking}, width ${width}`).toEqual(['one two three four']);
        expect(layout.widths[0]).toBeLessThanOrEqual(width);
        // Shrunk no more than it has to be.
        const natural = wide('one two three four', 40);
        expect(layout.widths[0]).toBeGreaterThan(Math.min(natural, width) * 0.99);
      }
    }
    // The spacing alone is wider than the box: the smallest size, and the words wrap.
    const { style: fit, measure: wide } = spaced(30);
    const floor = layoutText('one two three four', fit, 400, wide);
    expect(floor.size).toBeCloseTo(40 * 0.35);
    expect(floor.lines.length).toBeGreaterThan(1);
  });

  it('upper-cases when the style does', () => {
    expect(layoutText('gg', { ...style, uppercase: true }, 500, measure).lines).toEqual(['GG']);
  });
});

describe('thumbnail design edits', () => {
  /** A design with a text, a rectangle and a picture. */
  function layered(): ThumbnailDesign {
    const made = newThumbnailDesign();
    made.layers = [
      newElement('text', 'user-1', 'Song title'),
      newElement('rect', 'user-2', 'Band'),
      newElement('image', 'user-3', 'Logo'),
    ];
    return made;
  }
  const design = layered();

  it('adds layers on top with new ids and names', () => {
    const added = addElement(design, 'text', newName(design, 'Text'))!;
    expect(added.design.layers.at(-1)?.id).toBe(added.id);
    expect(added.id).toBe('user-4');
    // The new layer is called "Text 1", so the next is "Text 2".
    expect(added.design.layers.at(-1)?.name).toBe('Text 1');
    expect(newName(added.design, 'Text')).toBe('Text 2');
    expect(design.layers).toHaveLength(added.design.layers.length - 1);
  });

  it('adds a picture of the project, wide and in the open', () => {
    const picture = { sha256: 'a'.repeat(64), type: 'png' as const, name: '1m02-345 Song.png' };
    const first = addPicture(newThumbnailDesign(), picture)!;
    const second = addPicture(first.design, picture)!;
    expect(second.design.layers.map((element) => element.name)).toEqual(['Image 1', 'Image 2']);
    expect(findElement(second.design, second.id)).toMatchObject({
      type: 'image',
      source: picture,
      x: 760,
      y: 300,
      w: 480,
      h: 270,
      shape: 'rounded',
      border: 6,
    });
  });

  it('makes a square picture layer wide for a picture of the project, and no other', () => {
    const picture = { sha256: 'a'.repeat(64), type: 'png' as const, name: 'a.png' };
    expect(withPicture({ w: 240, h: 240 }, picture)).toEqual({ source: picture, w: 480, h: 270 });
    expect(withPicture({ w: 300, h: 240 }, picture)).toEqual({ source: picture });
  });

  it('duplicates above the original, offset', () => {
    const copy = duplicateElement(design, 'user-1');
    expect(copy).not.toBeNull();
    const { layers } = copy!.design;
    const index = layers.findIndex((layer) => layer.id === 'user-1');
    expect(layers[index + 1]?.id).toBe(copy!.id);
    expect(layers[index + 1]?.x).toBe(layers[index]!.x + 24);
    expect(layers[index + 1]?.name).toBe('Song title copy');
    expect(duplicateElement(design, 'nothing')).toBeNull();
  });

  it('reorders anywhere in the back-to-front order', () => {
    const back = moveInOrder(design, 'user-3', 0);
    expect(back.layers.map((layer) => layer.id)).toEqual(['user-3', 'user-1', 'user-2']);
    const front = moveInOrder(design, 'user-1', 999);
    expect(front.layers.at(-1)?.id).toBe('user-1');
    expect(moveInOrder(design, 'nothing', 1)).toBe(design);
  });

  it('updates and deletes by id', () => {
    const moved = updateElement(design, 'user-1', { x: 5 });
    expect(findElement(moved, 'user-1')?.x).toBe(5);
    expect(findElement(design, 'user-1')?.x).not.toBe(5);
    expect(findElement(deleteElement(design, 'user-1'), 'user-1')).toBeUndefined();
    expect(findElement(design, null)).toBeUndefined();
  });
});

describe('resizing by the handles', () => {
  const text = newElement('text', 'user-1', 'Text') as TextElement;
  const rect = newElement('rect', 'user-2', 'Rect') as RectElement;
  const badge = newElement('badge', 'user-3', 'Badge') as BadgeElement;

  it('a text side changes its width, a corner its size', () => {
    const drawn = { x: text.x, y: text.y, w: text.w, h: 80 };
    expect(resizeElement(text, drawn, 'e', 100, 0, false)).toEqual({ w: text.w + 100, x: text.x });
    const west = resizeElement(text, drawn, 'w', 100, 0, false) as Partial<TextElement>;
    expect(west.w).toBe(text.w - 100);
    expect(west.x).toBe(text.x + 100);
    const corner = resizeElement(text, drawn, 'se', text.w, 0, false) as Partial<TextElement>;
    expect(corner.w).toBe(text.w * 2);
    expect(corner.style?.size).toBe(text.style.size * 2);
  });

  it('a rectangle keeps its shape from a corner only when asked, and its opposite edge', () => {
    const drawn = { x: rect.x, y: rect.y, w: rect.w, h: rect.h };
    const free = resizeElement(rect, drawn, 'se', 10, 50, false);
    expect(free).toMatchObject({ w: rect.w + 10, h: rect.h + 50, x: rect.x, y: rect.y });
    const kept = resizeElement(rect, drawn, 'se', rect.w, 0, true) as Partial<RectElement>;
    expect(kept.w! / kept.h!).toBeCloseTo(rect.w / rect.h, 1);
    const north = resizeElement(rect, drawn, 'n', 0, 30, false);
    expect(north).toMatchObject({ h: rect.h - 30, y: rect.y + 30 });
    expect(resizeElement(rect, drawn, 'e', -10_000, 0, false)).toMatchObject({ w: 8 });
  });

  it('a badge scales its height', () => {
    const drawn = { x: badge.x, y: badge.y, w: 200, h: badge.h };
    const grown = resizeElement(badge, drawn, 'se', 0, badge.h, false);
    expect(grown).toMatchObject({ h: badge.h * 2, x: badge.x, y: badge.y });
  });
});

describe('badges and mods', () => {
  const badge = { ...(newElement('badge', 'user-1', 'Badge') as BadgeElement), byStatus: true };

  it('colours a badge by the status it says, or its own', () => {
    expect(badgeColours(badge, '#1')[0]).toBe('#ffd76a');
    expect(badgeColours(badge, 'NEW TOP PLAY')[0]).toBe('accent');
    expect(badgeColours(badge, 'FC')[0]).toBe('#6be39a');
    expect(badgeColours(badge, '2 MISSES')[0]).toBe('#ff6b7a');
    expect(badgeColours(badge, 'GG')).toEqual([badge.colour, badge.colour, badge.textColour]);
    expect(badgeColours({ ...badge, byStatus: false }, '#1')[0]).toBe(badge.colour);
  });

  it('lays the mods out at their alignment, NM only when asked', () => {
    const context = {
      font: '',
      letterSpacing: '',
      measureText: (text: string) => ({ width: text.length * 10 }),
    } as unknown as Canvas2D;
    const mods: ModsElement = {
      ...(newElement('mods', 'user-2', 'Mods') as ModsElement),
      x: 0,
      w: 1000,
      h: 40,
      gap: 0.25,
      align: 'right',
    };
    // Each badge is 20 + 28 wide, 10 apart.
    const layout = modsLayout(context, mods, ['HD', 'DT']);
    expect(layout.badges.map((badge) => badge.mod)).toEqual(['HD', 'DT']);
    expect(layout.box.w).toBeCloseTo(106);
    expect(layout.box.x).toBeCloseTo(1000 - 106);
    expect(modsLayout(context, { ...mods, showNM: false }, []).badges).toEqual([]);
    expect(modsLayout(context, { ...mods, showNM: true }, []).badges[0]?.mod).toBe('NM');
    const left = modsLayout(context, { ...mods, align: 'left' }, ['HD']);
    expect(left.box.x).toBe(0);
  });

  it('lays a mod the skin has an icon for out as wide as its picture, at the badge’s height', () => {
    const context = {
      font: '',
      letterSpacing: '',
      measureText: (text: string) => ({ width: text.length * 10 }),
    } as unknown as Canvas2D;
    const mods: ModsElement = {
      ...(newElement('mods', 'user-2', 'Mods') as ModsElement),
      x: 0,
      w: 1000,
      h: 40,
      gap: 0.25,
      align: 'left',
    };
    const picture = { image: {} as CanvasImageSource, aspect: 2 };
    const icons = (mod: string) => (mod === 'HD' || mod === 'DT' ? picture : null);
    const layout = modsLayout(context, mods, ['HD', 'HR', 'DT(1.3x)'], icons);
    // HD: an icon 80 wide; HR: no icon, a text badge 20 + 28; a rate written by hand: a text badge.
    expect(layout.badges.map((badge) => badge.icon !== null)).toEqual([true, false, false]);
    expect(layout.badges[0]!.w).toBe(80);
    expect(layout.badges[1]!.w).toBeCloseTo(48);
    // Without icons the layout is the one a thumbnail had before skins.
    expect(modsLayout(context, mods, ['HD', 'DT']).badges.map((b) => b.icon)).toEqual([null, null]);
  });
});

describe('thumbnail tokens', () => {
  it('warns of the unknown tokens only', () => {
    expect(tokenWarning('{pp}pp · {acc}')).toBeNull();
    expect(tokenWarning('{nope} and {pp}')).toBe('Unknown token {nope}: left as written.');
    expect(tokenWarning('{a} {b}')).toMatch(/^Unknown tokens/);
  });
});
