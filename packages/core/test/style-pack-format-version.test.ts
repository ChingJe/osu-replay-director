import { describe, expect, it } from 'vitest';
import { STYLE_PACK_FORMAT_VERSION } from '../src/style-packs/types.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import { minimalPack } from './style-pack-fixtures.ts';

type Json = Record<string, unknown>;

/** A leaderboard pack of `version` that writes `text` for each row (an expression in `{…}`). */
function boardPack(version: number, text: string): Json {
  return {
    ...minimalPack(),
    formatVersion: version,
    id: 'test:leaderboard.rows',
    type: 'leaderboard',
    name: 'Rows',
    box: { width: 300, height: 200, resize: 'scale' },
    root: [
      {
        type: 'repeat',
        each: 'leaderboard.rows',
        max: 8,
        layout: { direction: 'column', gap: 4 },
        item: { type: 'text', text, size: 20 },
      },
    ],
  };
}

function problems(pack: Json): string[] {
  const result = validateStylePack(pack, ['style.json']);
  return result.ok ? [] : result.errors.map(formatStylePackError);
}

describe('the format versions of a style pack', () => {
  it('knows version 2 and refuses a later one', () => {
    expect(STYLE_PACK_FORMAT_VERSION).toBe(2);
    expect(problems({ ...minimalPack(), formatVersion: 3 })).toEqual([
      'formatVersion: This style pack needs a newer version of osu-replay-director',
    ]);
  });

  it('reads a pack of version 1 as it always did', () => {
    expect(problems(boardPack(1, '{item.name} {thousands(item.score)}'))).toEqual([]);
    expect(problems(minimalPack())).toEqual([]);
  });

  it('refuses a pack of version 1 that reads the total score of a row, and says why', () => {
    expect(problems(boardPack(1, '{thousands(item.score.total)}'))).toEqual([
      'formatVersion: reads item.score.total, which needs formatVersion 2 or later (this pack says 1)',
    ]);
  });

  it('takes a pack of version 2 that reads it', () => {
    const text = "{item.score.total == null ? '—' : thousands(item.score.total)}";
    expect(problems(boardPack(2, text))).toEqual([]);
  });

  it('does not take the total score from a list that has none', () => {
    const pack = boardPack(2, '{item.score.total}');
    (pack.root as Json[])[0]!.each = 'play.modList';
    expect(problems(pack).join('\n')).toContain('which the repeated list does not have');
  });
});
