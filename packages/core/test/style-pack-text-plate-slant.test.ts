/**
 * `plate.slant`: the plate behind a text is a parallelogram, drawn as one shape. Any pack of
 * format version 3 or later may use it, without a stroke for now.
 */
import { describe, expect, it } from 'vitest';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import type { TextFrame } from '../src/style-packs/run/frame-types.ts';
import { frameOf, only } from './style-pack-run-fixtures.ts';
import { minimalPack } from './style-pack-fixtures.ts';

type Json = Record<string, unknown>;

/** The check of a pack of anyone, of the version that has the slant, made of `extra`. */
function check(root: unknown[], extra: Json = {}, options: { allowBuiltin?: boolean } = {}) {
  return validateStylePack(
    { ...minimalPack(), formatVersion: 3, id: 'test:score.run', root, ...extra },
    ['style.json'],
    options,
  );
}

function soundPack(root: unknown[]): StylePackManifest {
  const result = check(root);
  if (!result.ok) throw new Error(result.errors.map(formatStylePackError).join('\n'));
  return result.pack.manifest;
}

/** A text of 10 px (a character is 5 px wide) with a plate that has these properties. */
function plated(plate: Json, text = 'abcd'): TextFrame {
  const manifest = soundPack([
    { type: 'text', text, size: 10, plate: { fill: '#102030', ...plate } },
  ]);
  return only(frameOf(manifest), 'text');
}

function problems(
  plate: Json,
  extra: Json = {},
  options: { allowBuiltin?: boolean } = {},
): string[] {
  const result = check(
    [{ type: 'text', text: 'abcd', size: 10, plate: { fill: '#fff', ...plate } }],
    extra,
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
    const manifest = soundPack([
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
  const OWN = { id: 'builtin:score.run' };
  const OPEN = { allowBuiltin: true };

  it('is accepted in a pack of anyone', () => {
    expect(problems({ slant: 4 })).toEqual([]);
    expect(problems({ slant: 0 })).toEqual([]);
    // An expression that gives a number is a slant too, and one that gives a text is not.
    expect(problems({ slant: '2 * 3' })).toEqual([]);
    expect(problems({ slant: "'wide'" })).toEqual([expect.stringContaining('root[0].plate.slant')]);
  });

  it('is refused with a stroke, which a parallelogram would draw on its edge and not inside', () => {
    const stroke = { width: 2, colour: '#000' };
    const refused = ['root[0].plate.slant: cannot be used with a stroke yet'];
    expect(problems({ slant: 4, stroke })).toEqual(refused);
    // The two keys together are refused whatever they hold.
    expect(problems({ slant: 0, stroke })).toEqual(refused);
    expect(problems({ slant: 4, stroke: { width: 0, colour: '#000' } })).toEqual(refused);
    expect(problems({ stroke })).toEqual([]);
  });

  it('is refused with a stroke in one of the application’s own packs too', () => {
    const stroke = { width: 2, colour: '#000' };
    expect(problems({ slant: 4, stroke }, OWN, OPEN)).toEqual([
      'root[0].plate.slant: cannot be used with a stroke yet',
    ]);
    expect(problems({ slant: 4 }, OWN, OPEN)).toEqual([]);
    expect(problems({ slant: 4 }, { ...OWN, formatVersion: 2 }, OPEN)).toEqual([
      'root[0].plate.slant: needs formatVersion 3 or later (this pack says 2)',
    ]);
  });

  it('is not below 0, for anyone', () => {
    const refused = ['root[0].plate.slant: -1 is below 0'];
    expect(problems({ slant: -1 })).toEqual(refused);
    expect(problems({ slant: -1 }, OWN, OPEN)).toEqual(refused);
  });
});
