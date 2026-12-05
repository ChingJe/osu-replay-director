/**
 * `overflow: "ellipsis"`: a one-line text that is still too wide at its `minShrink` is cut to the
 * start of it that fits there, ended with an ellipsis. Any pack of format version 3 or later may
 * use it.
 */
import { describe, expect, it } from 'vitest';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import { nodeBox } from '../src/style-packs/run/frame-fit.ts';
import type { TextFrame } from '../src/style-packs/run/frame-types.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import { frameOf, only } from './style-pack-run-fixtures.ts';
import { minimalPack } from './style-pack-fixtures.ts';

type Json = Record<string, unknown>;

/** A pack of anyone, of the version that has `overflow`. */
function packJson(root: unknown[], extra: Json = {}): Json {
  return { ...minimalPack(), formatVersion: 3, id: 'test:score.run', root, ...extra };
}

function soundPack(root: unknown[], extra: Json = {}): StylePackManifest {
  const result = validateStylePack(packJson(root, extra), ['style.json']);
  if (!result.ok) throw new Error(result.errors.map(formatStylePackError).join('\n'));
  return result.pack.manifest;
}

/** An enum parameter `cut` that offers `values`, the first by default. */
function cutParam(...values: string[]): Json {
  return {
    params: [
      {
        key: 'cut',
        kind: 'enum',
        label: 'Cut',
        default: values[0],
        choices: values.map((value) => ({ value, label: value.toUpperCase() })),
      },
    ],
  };
}

/** The frame of a text of 10 px (a character is 5 px wide with the fixed-width measurer). */
function shown(node: Json, text: string, measurer?: TextMeasurer): TextFrame {
  const manifest = soundPack([{ type: 'text', text, size: 10, ...node }]);
  return only(frameOf(manifest, measurer === undefined ? {} : { measurer }), 'text');
}

const ELLIPSIS = { maxWidth: 20, minShrink: 0.5, overflow: 'ellipsis' };

describe('a one-line text with overflow ellipsis', () => {
  it('is cut at its floor to the longest start and an ellipsis that fit', () => {
    // 'abcdefghij' is 50 px; at the floor 0.5 a text may be 40 px (8 characters) wide.
    const text = shown(ELLIPSIS, 'abcdefghij');
    expect(text.text).toBe('abcdefg…');
    // The box is the cut text as drawn: 8 characters shrunk to the maxWidth.
    expect(text).toMatchObject({ shrink: 0.5, textWidth: 20 });
    expect(nodeBox(text)).toMatchObject({ width: 20 });
  });

  it('is cut at the floor of a text shrunk in both directions too', () => {
    const text = shown({ ...ELLIPSIS, shrink: 'both' }, 'abcdefghij');
    expect(text).toMatchObject({ text: 'abcdefg…', shrink: 0.5, textWidth: 20, ascent: 4 });
  });

  it('is shrunk, not cut, while it fits at its floor', () => {
    // 'abcdefgh' is 40 px: exactly the floor.
    expect(shown(ELLIPSIS, 'abcdefgh')).toMatchObject({ text: 'abcdefgh', shrink: 0.5 });
    expect(shown(ELLIPSIS, 'abcd')).toMatchObject({ text: 'abcd', shrink: 1 });
    expect(shown(ELLIPSIS, 'abcdef')).toMatchObject({ text: 'abcdef', shrink: 20 / 30 });
  });

  it('leaves an empty text empty, and a text with no room to measure by alone', () => {
    expect(shown(ELLIPSIS, '').text).toBe('');
    expect(shown({ maxWidth: 0, minShrink: 0.5, overflow: 'ellipsis' }, 'abcdefghij').text).toBe(
      'abcdefghij',
    );
  });

  it('does not cut when the least shrink is 0 (a text may shrink as much as it needs)', () => {
    const text = shown({ maxWidth: 20, minShrink: 0, overflow: 'ellipsis' }, 'abcdefghij');
    expect(text).toMatchObject({ text: 'abcdefghij', shrink: 0.4 });
  });

  it('is cut where it always was when overflow is clip or left out', () => {
    for (const overflow of [{ overflow: 'clip' }, {}]) {
      const text = shown({ maxWidth: 20, minShrink: 0.5, ...overflow }, 'abcdefghij');
      expect(text).toMatchObject({ text: 'abcdefghij', shrink: 0.5, textWidth: 25 });
    }
  });

  it('drops the space the cut leaves before the ellipsis', () => {
    // The 8 characters of 'abcdef gh' that fit end with a space: 'abcdef…' is shown.
    expect(shown(ELLIPSIS, 'abcdef ghij').text).toBe('abcdef…');
  });

  it('is not cut for the space at its end, which is not seen', () => {
    // 'abcdefgh' fits at the floor (40 px); the three spaces after it are not drawn.
    expect(shown(ELLIPSIS, 'abcdefgh   ').text).toBe('abcdefgh   ');
    // The same text with a character more is cut, and the cut does not keep the space either.
    expect(shown(ELLIPSIS, 'abcdefghi   ').text).toBe('abcdefg…');
  });

  it('is cut by what it measures: a full-width text keeps fewer characters (pessimistic measurer)', () => {
    // Full-width characters are 10 px, Latin ones 6.2 px: 40 px hold 3 full-width and the ellipsis, or 5 Latin and the ellipsis.
    const cjk = shown(ELLIPSIS, '日本語のとても長い曲名です', PESSIMISTIC_MEASURER);
    expect(cjk.text).toBe('日本語…');
    const latin = shown(ELLIPSIS, 'abcdefghijklmnop', PESSIMISTIC_MEASURER);
    expect(latin.text).toBe('abcde…');
    // Never wider than the room, whatever the font.
    expect(latin.textWidth).toBeLessThanOrEqual(20 + 1e-9);
    expect(cjk.textWidth).toBeLessThanOrEqual(20 + 1e-9);
  });

  it('never splits a character a reader sees as one (emoji, skin tones, flags, accents)', () => {
    const room = { maxWidth: 15, minShrink: 1, overflow: 'ellipsis' };
    // 15 px hold three code points. 'a' and the thumbs-up with a skin tone (two code points) and
    // the ellipsis are four, so only 'a…' fits.
    expect(shown(room, 'a👍🏽bcdef').text).toBe('a…');
    // A flag is two code points, so a room for one code point and the ellipsis shows nothing.
    expect(shown({ ...room, maxWidth: 10 }, '🇯🇵🇯🇵🇯🇵🇯🇵').text).toBe('');
    expect(shown(room, '🇯🇵🇯🇵🇯🇵🇯🇵').text).toBe('🇯🇵…');
    expect(shown({ ...room, maxWidth: 25 }, 'eéeéeéeé').text).toBe('eée…');
  });

  it('shows nothing when not even one character and the ellipsis fit', () => {
    // Two characters (10 px) at the floor are wider than 5 px.
    expect(shown({ maxWidth: 5, minShrink: 1, overflow: 'ellipsis' }, 'abcdef').text).toBe('');
    // A text of spaces has nothing to show before the ellipsis either.
    expect(shown({ maxWidth: 12, minShrink: 1, overflow: 'ellipsis' }, '     abc').text).toBe('');
    const frame = shown({ maxWidth: 5, minShrink: 1, overflow: 'ellipsis' }, 'abcdef');
    expect(nodeBox(frame)).toBeNull();
  });

  it('can be switched on by an enum parameter: cut with one choice, kept with the other', () => {
    const manifest = soundPack(
      [
        {
          type: 'text',
          text: 'abcdefghij',
          size: 10,
          maxWidth: 20,
          minShrink: 0.5,
          overflow: 'var(--cut)',
        },
      ],
      cutParam('clip', 'ellipsis'),
    );
    const text = (cut: string): string => only(frameOf(manifest, { params: { cut } }), 'text').text;
    expect(text('clip')).toBe('abcdefghij');
    expect(text('ellipsis')).toBe('abcdefg…');
  });
});

describe('overflow in a pack', () => {
  function problems(node: Json, extra: Json = {}, options: { allowBuiltin?: boolean } = {}) {
    const json = packJson([{ type: 'text', text: 'a', ...node }], extra);
    const result = validateStylePack(json, ['style.json'], options);
    return result.ok ? [] : result.errors.map(formatStylePackError);
  }

  const NEEDS_ROOM =
    'root[0].overflow: needs maxWidth and minShrink: the ellipsis ends a text that is too wide at its least shrink';
  const WRAPS =
    'root[0].overflow: cannot be used when the text wraps: a wrapped text already ends with an ellipsis where its maxHeight cuts it';
  const WRAPPED = { wrap: true, width: 20, maxWidth: 20, shrink: 'both', minShrink: 0.5 };

  it('is accepted in a pack of anyone', () => {
    expect(problems({ maxWidth: 20, minShrink: 0.5, overflow: 'ellipsis' })).toEqual([]);
    expect(problems({ overflow: 'clip' })).toEqual([]);
  });

  it('is checked the same in one of the application’s own packs', () => {
    const own = { id: 'builtin:score.run' };
    const open = { allowBuiltin: true };
    expect(problems({ maxWidth: 20, minShrink: 0.5, overflow: 'ellipsis' }, own, open)).toEqual([]);
    expect(problems({ overflow: 'ellipsis' }, own, open)).toEqual([NEEDS_ROOM]);
    expect(problems({ overflow: 'clip' }, { ...own, formatVersion: 1 }, open)).toEqual([
      'root[0].overflow: needs formatVersion 3 or later (this pack says 1)',
    ]);
  });

  it('needs a maxWidth and a minShrink, and a text that does not wrap', () => {
    expect(problems({ minShrink: 0.5, overflow: 'ellipsis' })).toEqual([NEEDS_ROOM]);
    expect(problems({ maxWidth: 20, overflow: 'ellipsis' })).toEqual([NEEDS_ROOM]);
    expect(problems({ overflow: 'ellipsis' })).toEqual([NEEDS_ROOM]);
    expect(problems({ ...WRAPPED, overflow: 'ellipsis' })).toEqual([WRAPS]);
  });

  it('is held to the same when an enum parameter could make it an ellipsis', () => {
    const either = cutParam('clip', 'ellipsis');
    const cut = { overflow: 'var(--cut)' };
    expect(problems({ minShrink: 0.5, ...cut }, either)).toEqual([NEEDS_ROOM]);
    expect(problems({ maxWidth: 20, ...cut }, either)).toEqual([NEEDS_ROOM]);
    expect(problems(cut, either)).toEqual([NEEDS_ROOM]);
    expect(problems({ ...WRAPPED, ...cut }, either)).toEqual([WRAPS]);
    // Whatever the parameter says now: the choice that is not the default counts too.
    expect(problems(cut, cutParam('ellipsis', 'clip'))).toEqual([NEEDS_ROOM]);
    expect(problems({ maxWidth: 20, minShrink: 0.5, ...cut }, either)).toEqual([]);
    expect(problems({ maxWidth: 20, minShrink: 0.5, wrap: false, ...cut }, either)).toEqual([]);
  });

  it('is held to nothing when no choice of the parameter is an ellipsis', () => {
    // Every choice is looked at, and none here is an ellipsis. (An enum needs two different
    // choices and `overflow` has two keywords, so a sound parameter always offers the ellipsis:
    // this parameter is refused for itself, and the property has nothing to add.)
    const never = cutParam('clip');
    const refused = ['params[0].choices: needs two or more choices'];
    const cut = { overflow: 'var(--cut)' };
    expect(problems(cut, never)).toEqual(refused);
    expect(problems({ maxWidth: 20, ...cut }, never)).toEqual(refused);
    expect(problems({ minShrink: 0.5, ...cut }, never)).toEqual(refused);
    expect(problems({ wrap: true, width: 20, ...cut }, never)).toEqual(refused);
  });

  it('is one of its keywords, also through a parameter', () => {
    expect(problems({ overflow: 'fade' })).toEqual([
      'root[0].overflow: must be one of clip, ellipsis, or var(--key) of an enum parameter',
    ]);
    expect(problems({ overflow: 'var(--cut)' }, cutParam('clip', 'fade'))).toEqual([
      expect.stringContaining(
        'root[0].overflow: reads an enum parameter with choices that are not',
      ),
    ]);
    expect(problems({ overflow: 'var(--none)' })).toEqual([
      'root[0].overflow: "none" is not an enum parameter of the pack',
    ]);
  });

  it('is not a property of the other nodes', () => {
    const json = packJson([{ type: 'rect', overflow: 'ellipsis' }]);
    expect(validateStylePack(json, ['style.json']).ok).toBe(false);
  });
});
