import { describe, expect, it } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { CHARACTER_INK } from '../src/style-packs/builtin/character/ink.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import { ELEMENT_TYPE_INFO, ELEMENT_TYPES } from '../src/styles/element-types.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { minimalPack } from './style-pack-fixtures.ts';

describe('the character element', () => {
  it('is an info element drawn by Ink, placed at the right below the keys, in no preset', () => {
    expect(ELEMENT_TYPES).toContain('character');
    expect(ELEMENT_TYPE_INFO.character.group).toBe('info');
    expect(ELEMENT_TYPE_INFO.character.defaultStyle).toBe('builtin:character.ink');
    expect(BUILTIN_STYLES.get('builtin:character.ink')?.type).toBe('character');
    const { box, place } = CHARACTER_INK;
    expect(box).toMatchObject({ width: 380, height: 330 });
    expect(place!.x).toBeGreaterThan(1920 / 2);
    expect(place!.x + box.width).toBeLessThanOrEqual(1920);
    expect(place!.y + box.height).toBeLessThanOrEqual(1080);
    for (const preset of BUILTIN_LAYOUT_PRESETS) {
      expect(JSON.stringify(preset), preset.id).not.toContain('"character"');
    }
  });

  it('is made only of the public format: the same pack passes as a user pack', () => {
    const own = { ...CHARACTER_INK, id: 'mine:character.ink' };
    const result = validateStylePack(own, ['style.json']);
    expect(result.ok ? [] : result.errors.map(formatStylePackError)).toEqual([]);
    expect(JSON.stringify(CHARACTER_INK.root)).not.toContain('builtin:');
  });

  it('is refused by a pack of a format version before 6, naming the one it needs', () => {
    const plain = (formatVersion: number) => ({
      ...minimalPack(),
      formatVersion,
      id: 'test:character.plain',
      type: 'character',
      root: [{ type: 'rect', x: 0, y: 0, width: 10, height: 10, fill: '#000000' }],
    });
    const problems = (pack: Record<string, unknown>) => {
      const result = validateStylePack(pack, ['style.json']);
      return result.ok ? [] : result.errors.map(formatStylePackError);
    };
    expect(problems(plain(6))).toEqual([]);
    for (const version of [1, 2, 3, 4, 5]) {
      expect(problems(plain(version))).toEqual([
        `type: needs formatVersion 6 or later (this pack says ${version})`,
      ]);
    }
  });

  it('has a colour row for each part, the cat and the desk under their own headings', () => {
    const rows = (CHARACTER_INK.params ?? []).map((param) => [
      param.group,
      param.label,
      param.kind,
    ]);
    expect(rows).toEqual([
      ['Cat', 'Body', 'colour'],
      ['Cat', 'Outline', 'colour'],
      ['Cat', 'Eyes', 'colour'],
      ['Cat', 'Paws', 'colour'],
      ['Desk', 'Desk', 'colour'],
      ['Desk', 'Tablet', 'colour'],
      ['Desk', 'Keys', 'colour'],
      ['Desk', 'Pressed key', 'colour'],
      ['Desk', 'Pen', 'colour'],
    ]);
  });
});
