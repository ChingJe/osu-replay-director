/**
 * `plate.slant`: the plate behind a text is a parallelogram, drawn as one shape. Only the
 * application's own packs may use it (it is not part of the public format yet).
 */
import { describe, expect, it } from 'vitest';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import type { TextFrame } from '../src/style-packs/run/frame-types.ts';
import { frameOf, only } from './style-pack-run-fixtures.ts';
import { minimalPack } from './style-pack-fixtures.ts';

type Json = Record<string, unknown>;

function check(root: unknown[], options: { id?: string; allowBuiltin?: boolean }) {
  return validateStylePack(
    { ...minimalPack(), id: options.id ?? 'builtin:score.run', root },
    ['style.json'],
    {
      ...(options.allowBuiltin === undefined ? {} : { allowBuiltin: options.allowBuiltin }),
    },
  );
}

function builtinPack(root: unknown[]): StylePackManifest {
  const result = check(root, { allowBuiltin: true });
  if (!result.ok) throw new Error(result.errors.map(formatStylePackError).join('\n'));
  return result.pack.manifest;
}

/** A text of 10 px (a character is 5 px wide) with a plate that has these properties. */
function plated(plate: Json, text = 'abcd'): TextFrame {
  const manifest = builtinPack([
    { type: 'text', text, size: 10, plate: { fill: '#102030', ...plate } },
  ]);
  return only(frameOf(manifest), 'text');
}

function problems(plate: Json, options: { id?: string; allowBuiltin?: boolean }): string[] {
  const result = check(
    [{ type: 'text', text: 'abcd', size: 10, plate: { fill: '#fff', ...plate } }],
    options,
  );
  return result.ok ? [] : result.errors.map(formatStylePackError);
}

describe('a plate with a slant', () => {
  it('keeps the slant, and is as wide as the text and its padding', () => {
    // 'abcd' is 20 wide; the padding is 6 either side.
    expect(plated({ slant: 6, padding: [6, 0] }).plate).toMatchObject({
      x: -6,
      width: 32,
      slant: 6,
    });
  });

  it('has no slant field when it is not slanted', () => {
    expect(plated({}).plate).not.toHaveProperty('slant');
    expect(plated({ slant: 0 }).plate).not.toHaveProperty('slant');
  });

  it('is held to the width of the plate', () => {
    expect(plated({ slant: 100 }).plate).toMatchObject({ width: 20, slant: 20 });
  });

  it('follows the text as drawn: the slant stays what was written when the text is shrunk', () => {
    const manifest = builtinPack([
      {
        type: 'text',
        text: 'abcd',
        size: 10,
        maxWidth: 10,
        plate: { fill: '#fff', slant: 3, padding: [3, 0] },
      },
    ]);
    // The text is squeezed to 10 wide; the plate is that and the padding.
    expect(only(frameOf(manifest), 'text').plate).toMatchObject({ width: 16, slant: 3 });
  });
});

describe('the slant of a plate in the validator', () => {
  it('is refused to a pack of anyone else', () => {
    const refused = ['root[0].plate.slant: is not available to style packs yet'];
    expect(problems({ slant: 4 }, { id: 'test:score.run' })).toEqual(refused);
    // The namespace is refused as well where the application's own packs are not open.
    expect(problems({ slant: 4 }, { allowBuiltin: false })).toEqual(
      expect.arrayContaining(refused),
    );
    expect(problems({ slant: 4 }, { id: 'mine:score.run', allowBuiltin: true })).toEqual(refused);
  });

  it('is accepted in the application’s own packs', () => {
    expect(problems({ slant: 4 }, { allowBuiltin: true })).toEqual([]);
    // An expression that gives a number is a slant too, and one that gives a text is not.
    expect(problems({ slant: '2 * 3' }, { allowBuiltin: true })).toEqual([]);
    expect(problems({ slant: "'wide'" }, { allowBuiltin: true })).toEqual([
      expect.stringContaining('root[0].plate.slant'),
    ]);
  });

  it('is refused with a stroke, which a parallelogram would draw on its edge and not inside', () => {
    const stroke = { width: 2, colour: '#000' };
    expect(problems({ slant: 4, stroke }, { allowBuiltin: true })).toEqual([
      'root[0].plate.slant: cannot be used with a stroke yet',
    ]);
    expect(problems({ stroke }, { allowBuiltin: true })).toEqual([]);
  });

  it('is not below 0', () => {
    expect(problems({ slant: -1 }, { allowBuiltin: true })).toEqual([
      'root[0].plate.slant: -1 is below 0',
    ]);
  });
});
