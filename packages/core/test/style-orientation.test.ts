import { describe, expect, it } from 'vitest';
import { packStyleDefinition } from '../src/style-packs/pack-style.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { registryWithPacks } from '../src/styles/registry.ts';
import type { StyleDefinition } from '../src/styles/registry.ts';
import { boxInShape, shapeOfStyle, verticalStyleOf } from '../src/styles/style-shape.ts';
import { minimalPack } from './style-pack-fixtures.ts';

type Json = Record<string, unknown>;

const vertical = (change: Json = {}): Json => ({
  ...minimalPack(),
  formatVersion: 5,
  orientation: 'vertical',
  ...change,
});

const card = (change: Json = {}): Json =>
  vertical({
    id: 'test:results.plain-vertical',
    type: 'results',
    box: { width: 1080, height: 1920, resize: 'scale' },
    place: { x: 0, y: 0 },
    scene: { natural: 4000 },
    root: [{ type: 'text', text: '{player.name}', size: 40 }],
    ...change,
  });

function problems(pack: Json): string[] {
  const result = validateStylePack(pack, ['style.json']);
  return result.ok ? [] : result.errors.map(formatStylePackError);
}

function styleOf(pack: Json): StyleDefinition {
  const result = validateStylePack(pack, ['style.json']);
  if (!result.ok) throw new Error(result.errors.map(formatStylePackError).join());
  return packStyleDefinition(result.pack.manifest, result.pack.needs, 'a'.repeat(64));
}

describe('a style made for vertical videos', () => {
  it('says so, and a style that says nothing is horizontal', () => {
    expect(problems(vertical())).toEqual([]);
    expect(shapeOfStyle(styleOf(vertical()))).toBe('vertical');
    expect(shapeOfStyle(styleOf(minimalPack()))).toBe('horizontal');
    expect(styleOf(minimalPack())).not.toHaveProperty('orientation');
    for (const style of BUILTIN_STYLES.styles)
      expect(shapeOfStyle(style), style.id).toBe(
        style.id.endsWith('-vertical') ? 'vertical' : 'horizontal',
      );
  });

  it('is refused by a pack of an earlier format version, naming the one it needs', () => {
    for (const version of [1, 2, 3, 4]) {
      expect(problems(vertical({ formatVersion: version }))).toEqual([
        `orientation: needs formatVersion 5 or later (this pack says ${version})`,
      ]);
    }
  });

  it('is said in one way only', () => {
    for (const orientation of ['horizontal', 'landscape', '', null, 1]) {
      expect(problems(vertical({ orientation })), String(orientation)).toEqual([
        'orientation: must be "vertical"; a style made for horizontal videos leaves it out',
      ]);
    }
  });

  it('has a card in the whole vertical frame', () => {
    expect(problems(card())).toEqual([]);
    expect(problems(card({ box: { width: 1920, height: 1080 } }))).toEqual([
      'box: must be 1080 × 1920 and scale, the whole frame at the reference size',
    ]);
    expect(problems(card({ orientation: undefined, formatVersion: 4 }))).toContain(
      'box: must be 1920 × 1080 and scale, the whole frame at the reference size',
    );
  });

  it('is no thumbnail', () => {
    expect(problems(vertical({ id: 'test:thumbnail.tall', type: 'thumbnail' }))).toContain(
      'orientation: is not for a thumbnail, which is always horizontal',
    );
  });
});

describe('the place of a style in a video of the other shape', () => {
  it('is the one it says in its own shape', () => {
    const box = { x: -7, y: 1079, width: 300, height: 80 };
    expect(boxInShape(box, 'horizontal', 'horizontal')).toEqual(box);
    expect(boxInShape(box, 'vertical', 'vertical')).toEqual(box);
  });

  it('keeps the size and the share of the frame its centre is at, both ways', () => {
    const box = { x: 860, y: 500, width: 200, height: 80 };
    const tall = boxInShape(box, 'horizontal', 'vertical');
    expect(tall).toEqual({ x: 440, y: 920, width: 200, height: 80 });
    expect(boxInShape(tall, 'vertical', 'horizontal')).toEqual(box);
  });

  it('stays inside the frame, and in the middle of one it is larger than', () => {
    const corner = { x: 1600, y: 1000, width: 300, height: 80 };
    expect(boxInShape(corner, 'horizontal', 'vertical')).toEqual({
      ...corner,
      x: 780,
      y: 1808.89,
    });
    const wide = { x: 0, y: 0, width: 1920, height: 60 };
    expect(boxInShape(wide, 'horizontal', 'vertical')).toEqual({ ...wide, x: -420, y: 23.33 });
  });
});

describe('the vertical style of a group', () => {
  const tall = styleOf(card());
  const plain = (id: string, orientation?: 'vertical'): StyleDefinition => {
    const { orientation: _own, ...rest } = tall;
    return { ...rest, id, ...(orientation === undefined ? {} : { orientation }) };
  };
  const styles = registryWithPacks(BUILTIN_STYLES, [
    tall,
    plain('test:results.plain'),
    plain('test:results.plain-track'),
    plain('test:results.other'),
    plain('test:results.other-vertical'),
    plain('test:results.dark-blue'),
    plain('test:results.dark-vertical', 'vertical'),
    plain('test:results.sea-green'),
    plain('test:results.sea-green-track'),
    plain('test:results.sea-green-vertical', 'vertical'),
  ]);

  it('is the one named after the style, or after the group of an optional style', () => {
    expect(verticalStyleOf(styles, 'test:results.plain')).toBe(tall);
    expect(verticalStyleOf(styles, 'test:results.plain-track')).toBe(tall);
  });

  it('is not that of another style whose name begins the same', () => {
    expect(verticalStyleOf(styles, 'test:results.dark-blue')).toBeNull();
    expect(verticalStyleOf(styles, 'test:results.sea-green-track')?.id).toBe(
      'test:results.sea-green-vertical',
    );
  });

  it('is none for a group without one, a style that only has the name, and a vertical style', () => {
    expect(verticalStyleOf(styles, 'builtin:results.block')).toBeNull();
    expect(verticalStyleOf(styles, 'test:results.other')).toBeNull();
    expect(verticalStyleOf(styles, tall.id)).toBeNull();
    expect(verticalStyleOf(styles, 'gone:results.lost')).toBeNull();
  });
});
