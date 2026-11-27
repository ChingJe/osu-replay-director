import { describe, expect, it } from 'vitest';
import { FONT_FILE, IMAGE_FILE, styleArchiveProblem } from '../src/style-packs/archive.ts';
import { ExpressionError, parseExpression, parseTemplate } from '../src/style-packs/expression.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import { minimalPack } from './style-pack-fixtures.ts';

type Json = Record<string, unknown>;

function problems(pack: Json, files: string[] = ['style.json']): string[] {
  const result = validateStylePack(pack, files);
  return result.ok ? [] : result.errors.map(formatStylePackError);
}

function withRoot(node: Json, extra: Json = {}): Json {
  return { ...minimalPack(), root: [node], ...extra };
}

const INHERITED = ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf'];

describe('names that exist on every JavaScript object', () => {
  it.each(INHERITED)('%s is not a value, a function, an event or a theme name', (name) => {
    for (const source of [
      name,
      `${name}(1)`,
      `since(${name})`,
      `theme.${name}`,
      `event.${name}`,
      `item.${name}`,
    ]) {
      const found = problems(withRoot({ type: 'rect', x: source }));
      expect(found, source).toHaveLength(1);
      expect(found[0], source).toMatch(/^root\[0\]\.x: /);
    }
  });

  it.each(INHERITED)('%s as a variable body or animation event is refused too', (name) => {
    expect(problems({ ...minimalPack(), vars: { x: name } })).toHaveLength(1);
    const animated = withRoot(
      { type: 'rect', animations: [{ keyframes: 'k', on: name, duration: 1 }] },
      { keyframes: { k: { '0%': { x: 1 } } } },
    );
    expect(problems(animated)[0]).toMatch(/not an event/);
  });

  it.each(INHERITED)(
    '%s as a repeat list, parameter kind or keyframe property is refused',
    (name) => {
      expect(
        problems(withRoot({ type: 'repeat', each: name, max: 1, item: { type: 'rect' } }))[0],
      ).toMatch(/not a value a style pack can read/);
      expect(
        problems({
          ...minimalPack(),
          params: [{ key: 'a', kind: name, label: 'A', default: 1 }],
        })[0],
      ).toMatch(/must be one of/);
      const frames = { k: { '0%': { [name]: 1 } } };
      const animated = withRoot(
        { type: 'rect', animations: [{ keyframes: 'k', on: 'miss', duration: 1 }] },
        { keyframes: frames },
      );
      expect(problems(animated).join('\n')).toMatch(/cannot be animated/);
    },
  );

  it('event and item fields do not leak either', () => {
    const frames = { k: { '0%': { x: 'event.constructor' } } };
    const animated = withRoot(
      { type: 'rect', animations: [{ keyframes: 'k', on: 'combo.break', duration: 1 }] },
      { keyframes: frames },
    );
    expect(problems(animated).join('\n')).toMatch(/does not carry/);
    const marks = {
      ...minimalPack(),
      type: 'hitError',
      id: 'test:hitError.x',
      root: [
        {
          type: 'repeat',
          each: 'hitError.marks',
          max: 1,
          item: { type: 'rect', x: 'item.toString' },
        },
      ],
    };
    expect(problems(marks).join('\n')).toMatch(/does not have/);
  });
});

describe('file names Windows reserves', () => {
  it.each(['con', 'prn', 'aux', 'nul', 'com1', 'com9', 'lpt1'])(
    '%s is not a picture or font name',
    (stem) => {
      expect(IMAGE_FILE.test(`images/${stem}.png`)).toBe(false);
      expect(FONT_FILE.test(`fonts/${stem}.ttf`)).toBe(false);
      expect(IMAGE_FILE.test(`images/${stem}x.png`)).toBe(true);
    },
  );

  it('refuses them in an archive and in style.json', () => {
    const entry = (name: string) => ({ name, kind: 'file' as const, size: 1, packedSize: 1 });
    expect(styleArchiveProblem([entry('style.json'), entry('images/con.png')])).toContain(
      'has no place',
    );
    const pack = {
      ...minimalPack(),
      assets: { a: { file: 'images/nul.png' } },
      root: [{ type: 'image', src: 'a' }],
    };
    expect(problems(pack, ['style.json', 'images/nul.png']).join('\n')).toContain(
      'must be images/',
    );
  });
});

describe('expression limits', () => {
  it('refuses a number that is not finite', () => {
    expect(() => parseExpression('9'.repeat(400))).toThrow(/too large/);
    expect(() => parseExpression(`1${'0'.repeat(400)}ms`)).toThrow(ExpressionError);
  });

  it('caps the {…} parts of a template', () => {
    expect(parseTemplate('{1}'.repeat(16))).toHaveLength(16);
    expect(() => parseTemplate('{1}'.repeat(17))).toThrow(/more than 16/);
  });

  it('reads a } inside a quoted text of a template part', () => {
    expect(parseTemplate("{client == '}' ? 1 : 2}")).toHaveLength(1);
    expect(() => parseTemplate("{'}")).toThrow(/not closed/);
  });
});
