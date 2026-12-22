import { describe, expect, it } from 'vitest';
import { FILE_NAME_TOKENS, formatFileName } from '../src/index.ts';
import type { FileNameValues } from '../src/index.ts';
import { TEXT_TOKENS, formatTemplate, hasTokens, tokensFor } from '../src/text-template.ts';
import type { TextValues } from '../src/text-template.ts';

const values: TextValues = {
  player: 'Sample Player',
  artist: 'Lumen Drift',
  title: 'Velvet Horizon',
  diff: 'Insane',
  mods: 'HDDT',
  acc: '98.71',
  pp: '412',
  stars: '6.84',
  status: 'FC',
};

describe('the token registry', () => {
  it('names every token once', () => {
    const names = TEXT_TOKENS.map((token) => token.name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^[a-z_]+$/);
  });

  it('offers file names exactly their own tokens, and the other texts every one but the range', () => {
    expect(tokensFor('fileName')).toEqual([...FILE_NAME_TOKENS]);
    // The caption is the thumbnail's alone.
    expect(tokensFor('youtube')).toEqual(
      TEXT_TOKENS.map((token) => token.name).filter(
        (name) => name !== 'range' && name !== 'caption',
      ),
    );
  });
});

describe('formatTemplate', () => {
  it('fills in short tokens without units, and nothing for a token without a value', () => {
    expect(
      formatTemplate(
        '{player} | {artist} - {title} [{diff}] +{mods} {acc}% {pp}pp {rank}',
        values,
        {
          purpose: 'youtube',
        },
      ),
    ).toEqual({
      text: 'Sample Player | Lumen Drift - Velvet Horizon [Insane] +HDDT 98.71% 412pp ',
      unknownTokens: [],
      missingFields: [],
    });
  });

  it('keeps and reports groups that are not tokens of the purpose', () => {
    expect(formatTemplate('{stars} {Player} {} {x}', values, { purpose: 'fileName' })).toEqual({
      text: '{stars} {Player} {} {x}',
      unknownTokens: ['{stars}', '{Player}', '{}', '{x}'],
      missingFields: [],
    });
    expect(formatTemplate('{stars}', values, { purpose: 'thumbnail' }).text).toBe('6.84');
  });

  it('reads doubled braces as literal ones, except in file names', () => {
    expect(formatTemplate('{{player}} }} {{', values, { purpose: 'scene' }).text).toBe(
      '{player} } {',
    );
    expect(formatTemplate('{{player}}', values, { purpose: 'fileName' }).text).toBe(
      '{Sample Player}',
    );
  });

  it('can keep short tokens without a value as written', () => {
    expect(
      formatTemplate(
        '{player} {rank} {title}',
        { player: 'P' },
        {
          purpose: 'scene',
          keepTokensWithoutValue: true,
        },
      ),
    ).toEqual({
      text: 'P {rank} {title}',
      unknownTokens: ['{rank}', '{title}'],
      missingFields: [],
    });
  });

  it('asks the caller for field tokens and reports the missing ones', () => {
    const field = (name: string) =>
      name === 'play.accuracy' ? '98.71%' : name === 'online.rank' ? null : undefined;
    expect(
      formatTemplate('{play.accuracy} {online.rank} {play.nothing}', values, {
        purpose: 'scene',
        field,
      }),
    ).toEqual({
      text: '98.71%  {play.nothing}',
      unknownTokens: ['{play.nothing}'],
      missingFields: ['online.rank'],
    });
    // Without a resolver, field tokens are unknown.
    expect(formatTemplate('{play.accuracy}', values, { purpose: 'scene' }).unknownTokens).toEqual([
      '{play.accuracy}',
    ]);
  });
});

describe('file names through the registry', () => {
  const names: FileNameValues = {
    player: 'P',
    artist: 'A',
    title: 'T',
    diff: 'D',
    mods: 'NM',
    acc: '100.00',
    pp: '',
    date: '2026-10-29',
    range: '',
  };

  it('fill in as before, braces included', () => {
    expect(formatFileName('{{player}} {pp} {date}', names)).toEqual({
      name: '{P} 2026-10-29',
      unknownTokens: [],
      removedCharacters: false,
      shortened: false,
    });
  });
});

describe('hasTokens', () => {
  it('reads a template the way formatTemplate does', () => {
    // A token with a stray brace after it is still a token.
    expect(hasTokens('{acc}}', 'scene')).toBe(true);
    expect(hasTokens('Score {acc}}%', 'scene')).toBe(true);
    expect(hasTokens('{{{acc}}}', 'scene')).toBe(true);
    expect(hasTokens('{{acc}}', 'scene')).toBe(false);
    expect(hasTokens('plain text', 'scene')).toBe(false);
    expect(hasTokens('', 'scene')).toBe(false);
    // File names do not escape braces, so there `{{acc}}` has the group `{acc}`.
    expect(hasTokens('{{acc}}', 'fileName')).toBe(true);
    // Whatever it says, the filled text agrees: a template without a token is its own text.
    for (const template of ['{acc}}', '{{{acc}}}', '{{acc}}', 'a}}b{{c']) {
      const filled = formatTemplate(template, { acc: '1' }, { purpose: 'scene' }).text;
      expect(hasTokens(template, 'scene'), template).toBe(
        filled !== formatTemplate(template, {}, { purpose: 'scene' }).text,
      );
    }
  });
});

describe('optional sections', () => {
  const fill = (template: string, given: TextValues = values, purpose = 'youtube' as const) =>
    formatTemplate(template, given, { purpose });

  it('are written when every token in them has a value, and left out when one has none', () => {
    expect(fill('{acc}%{? {pp}pp?}').text).toBe('98.71% 412pp');
    expect(fill('{acc}%{? {pp}pp?}', { ...values, pp: '' }).text).toBe('98.71%');
    expect(fill('{acc}%{? {pp}pp?}', { acc: '98.71' }).text).toBe('98.71%');
    // One empty token is enough: the section is not half written.
    expect(fill('{?{pp}pp / {combo}x?}', { pp: '412' }).text).toBe('');
  });

  it('may hold other sections, and write a section of plain text', () => {
    expect(fill('{?{player}{? ({stars}★)?}?}', { player: 'A' }).text).toBe('A');
    expect(fill('{?{player}{? ({stars}★)?}?}', { player: 'A', stars: '5' }).text).toBe('A (5★)');
    expect(fill('{?{player}{? ({stars}★)?}?}', { stars: '5' }).text).toBe('');
    expect(fill('a{?b?}c').text).toBe('abc');
  });

  it('read a section that is not closed, or closed before it is opened, as plain text', () => {
    expect(fill('{? {pp}pp').text).toBe('{? 412pp');
    expect(fill('x ?} {pp}').text).toBe('x ?} 412');
    expect(fill('?}{? {pp}pp').text).toBe('?}{? 412pp');
  });

  it('still report the unknown tokens inside a section that is left out', () => {
    const filled = fill('{?{pp} {nope}?}', { pp: '' });
    expect(filled.text).toBe('');
    expect(filled.unknownTokens).toEqual(['{nope}']);
  });

  it('count as a token for hasTokens, and keep braces escaped', () => {
    expect(hasTokens('{?text?}', 'youtube')).toBe(true);
    expect(hasTokens('{? open', 'youtube')).toBe(false);
    expect(fill('{{?{pp}?}}').text).toBe('{?412?}');
  });

  it('are not part of a file name, which keeps its braces as written', () => {
    expect(formatTemplate('{? {pp}pp?}', values, { purpose: 'fileName' })).toMatchObject({
      text: '{? 412pp?}',
    });
  });
});
