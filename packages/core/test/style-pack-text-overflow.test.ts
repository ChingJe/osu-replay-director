/**
 * `overflow: "ellipsis"`: a one-line text that is still too wide at its `minShrink` is cut to the
 * start of it that fits there, ended with an ellipsis. Only the application's own packs may use
 * it (it is not part of the public format yet).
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

function builtinPack(root: unknown[]): StylePackManifest {
  const json = { ...minimalPack(), id: 'builtin:score.run', root };
  const result = validateStylePack(json, ['style.json'], { allowBuiltin: true });
  if (!result.ok) throw new Error(result.errors.map(formatStylePackError).join('\n'));
  return result.pack.manifest;
}

/** The frame of a text of 10 px (a character is 5 px wide with the fixed-width measurer). */
function shown(node: Json, text: string, measurer?: TextMeasurer): TextFrame {
  const manifest = builtinPack([{ type: 'text', text, size: 10, ...node }]);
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

  it('can be switched on by an enum parameter', () => {
    const json = {
      ...minimalPack(),
      id: 'builtin:score.run',
      params: [
        {
          key: 'cut',
          kind: 'enum',
          label: 'Cut',
          default: 'clip',
          choices: [
            { value: 'clip', label: 'Keep' },
            { value: 'ellipsis', label: 'Ellipsis' },
          ],
        },
      ],
      root: [
        {
          type: 'text',
          text: 'abcdefghij',
          size: 10,
          maxWidth: 20,
          minShrink: 0.5,
          overflow: 'var(--cut)',
        },
      ],
    };
    const result = validateStylePack(json, ['style.json'], { allowBuiltin: true });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const text = (cut: string): string =>
      only(frameOf(result.pack.manifest, { params: { cut } }), 'text').text;
    expect(text('clip')).toBe('abcdefghij');
    expect(text('ellipsis')).toBe('abcdefg…');
  });
});

describe('overflow in a pack', () => {
  function problems(node: Json, options: { allowBuiltin?: boolean; id?: string } = {}): string[] {
    const json = {
      ...minimalPack(),
      id: options.id ?? 'builtin:score.run',
      root: [{ type: 'text', text: 'a', ...node }],
    };
    const result = validateStylePack(json, ['style.json'], {
      ...(options.allowBuiltin === undefined ? {} : { allowBuiltin: options.allowBuiltin }),
    });
    return result.ok ? [] : result.errors.map(formatStylePackError);
  }

  it('is refused to a pack of anyone else', () => {
    const node = { maxWidth: 20, minShrink: 0.5, overflow: 'ellipsis' };
    expect(problems(node, { id: 'test:score.run' })).toEqual([
      'root[0].overflow: is not available to style packs yet',
    ]);
    // The namespace of the application is refused to others, so the property is too.
    expect(problems(node, { allowBuiltin: false })).toEqual(
      expect.arrayContaining(['root[0].overflow: is not available to style packs yet']),
    );
    // A pack of another namespace is refused it even where the application's namespace is open.
    expect(problems(node, { id: 'mine:score.run', allowBuiltin: true })).toEqual([
      'root[0].overflow: is not available to style packs yet',
    ]);
    expect(problems({ overflow: 'clip' }, { id: 'test:score.run' })).toHaveLength(1);
  });

  it('is accepted in the application’s own packs', () => {
    const node = { maxWidth: 20, minShrink: 0.5, overflow: 'ellipsis' };
    expect(problems(node, { allowBuiltin: true })).toEqual([]);
    expect(problems({ overflow: 'clip' }, { allowBuiltin: true })).toEqual([]);
  });

  it('needs a maxWidth and a minShrink, and a text that does not wrap', () => {
    expect(problems({ minShrink: 0.5, overflow: 'ellipsis' }, { allowBuiltin: true })).toEqual([
      expect.stringContaining('root[0].overflow: needs maxWidth and minShrink'),
    ]);
    expect(problems({ maxWidth: 20, overflow: 'ellipsis' }, { allowBuiltin: true })).toEqual([
      expect.stringContaining('needs maxWidth and minShrink'),
    ]);
    expect(
      problems(
        {
          wrap: true,
          width: 20,
          maxWidth: 20,
          shrink: 'both',
          minShrink: 0.5,
          overflow: 'ellipsis',
        },
        { allowBuiltin: true },
      ),
    ).toEqual([expect.stringContaining('cannot be used when the text wraps')]);
  });

  it('is one of its keywords', () => {
    expect(problems({ overflow: 'fade' }, { allowBuiltin: true })).toEqual([
      'root[0].overflow: must be one of clip, ellipsis, or var(--key) of an enum parameter',
    ]);
  });

  it('is not a property of the other nodes', () => {
    const json = {
      ...minimalPack(),
      id: 'builtin:score.run',
      root: [{ type: 'rect', overflow: 'ellipsis' }],
    };
    const result = validateStylePack(json, ['style.json'], { allowBuiltin: true });
    expect(result.ok).toBe(false);
  });
});
