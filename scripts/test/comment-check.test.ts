import { describe, expect, it } from 'vitest';
import { checkComments, findExcuses, HEADER_LINES, headerLength } from '../check-comments.mjs';

const words = (text: string) => findExcuses(text).map(({ line, word }) => `${line}:${word}`);
const lines = (count: number) => Array.from({ length: count }, (_, i) => `// line ${i + 1}`);
const noConfig = { headers: {}, words: {} };

describe('the check for comments that excuse a shortcut', () => {
  it('finds each excusing word in a line comment, a block comment and a doc comment', () => {
    const text = [
      'const a = 1; // a workaround for the size',
      '/* a hack */',
      '/**',
      ' * Kept as a stopgap, a band-aid, a quick fix, a kludge.',
      ' */',
      '// done for now',
      '// only for the time being',
      '// we work around it',
      '// hacky',
    ].join('\n');
    expect(words(text)).toEqual([
      '1:workaround',
      '2:hack',
      '4:stopgap',
      '4:band-aid',
      '4:quick fix',
      '4:kludge',
      '6:for now',
      '7:for the time being',
      '8:work around',
      '9:hack',
    ]);
  });

  it('is not case sensitive and reads whole words only', () => {
    expect(words('// WORKAROUND, Hack and For Now')).toEqual([
      '1:workaround',
      '1:hack',
      '1:for now',
    ]);
    expect(words('// a hacker, shacks, a network, a workaround_kind is not here')).toEqual([]);
    expect(words('// asks for nowhere, for nowadays')).toEqual([]);
  });

  it('finds a phrase that a comment breaks over two lines', () => {
    expect(words('// good only for\n// now')).toEqual(['1:for now']);
    expect(words('/*\n * for the time\n * being\n */')).toEqual(['2:for the time being']);
  });

  it('leaves alone a comment of the same run or block that links its source', () => {
    const run = [
      '// A workaround for a Chromium bug,',
      '// see https://issues.example.org/1.',
    ].join('\n');
    expect(words(run)).toEqual([]);
    expect(words('/** a hack for\n * https://example.org/bug */')).toEqual([]);
    // The link must be in the same comment: a blank line or code between ends the run.
    expect(words('// see https://example.org\n\n// a workaround')).toEqual(['3:workaround']);
    expect(words('// see https://example.org\nconst a = 1; // a workaround')).toEqual([
      '2:workaround',
    ]);
  });

  it('does not read strings, identifiers or code', () => {
    const text = [
      "const a = 'a workaround for now';",
      'const b = `a hack',
      'for now`;',
      'const workaround = hack(forNow);',
      "const c = '// a hack'; // fine",
    ].join('\n');
    expect(words(text)).toEqual([]);
  });

  it('reads files with Windows line endings the same way', () => {
    const text = '// a workaround\r\n// for\r\n// now\r\nconst a = 1;\r\n/* a hack */\r\n';
    expect(words(text)).toEqual(['1:workaround', '2:for now', '5:hack']);
    expect(words('// see https://example.org\r\n// a workaround\r\n')).toEqual([]);
  });
});

describe('the check for long module headers', () => {
  it('counts the lines of a line-comment header, a block header and a doc header', () => {
    expect(headerLength(`${lines(5).join('\n')}\nimport a from 'a';\n`)).toBe(5);
    expect(headerLength('/*\n * a\n * b\n */\nexport {};\n')).toBe(4);
    expect(headerLength('/** One line. */\nexport {};\n')).toBe(1);
  });

  it('stops the header at a blank line, and does not count a comment after a statement', () => {
    expect(headerLength(`${lines(3).join('\n')}\n\n${lines(20).join('\n')}\n`)).toBe(3);
    expect(headerLength(`import a from 'a';\n${lines(20).join('\n')}\n`)).toBe(0);
    expect(headerLength('\n\n// after blank lines\n// two\nexport {};')).toBe(2);
  });

  it('skips a shebang line and a byte order mark', () => {
    expect(headerLength(`#!/usr/bin/env node\n${lines(4).join('\n')}\n`)).toBe(4);
    expect(headerLength(`﻿${lines(4).join('\n')}\n`)).toBe(4);
  });

  it('counts a header with Windows line endings the same', () => {
    expect(headerLength(`${lines(13).join('\r\n')}\r\nexport {};\r\n`)).toBe(13);
    expect(headerLength('/**\r\n * a\r\n */\r\nexport {};')).toBe(3);
  });

  it('fails above the limit and passes at it', () => {
    const at = lines(HEADER_LINES).join('\n');
    const over = lines(HEADER_LINES + 1).join('\n');
    const check = (text: string, header = true) =>
      checkComments({ checked: new Map([['a.ts', { text, header }]]), config: noConfig });
    expect(check(at)).toEqual([]);
    expect(check(over).map(({ kind }) => kind)).toEqual(['header']);
    expect(check(over)[0]?.message).toContain('a.ts: the header is 13 lines');
    // Files whose headers are not limited (tests) are read for words only.
    expect(check(over, false)).toEqual([]);
  });
});

describe('the exceptions in the config', () => {
  const check = (text: string, config: Partial<typeof noConfig>, header = true) =>
    checkComments({
      checked: new Map([['a.ts', { text, header }]]),
      config: { ...noConfig, ...config },
    }).map(({ kind, message }) => `${kind}: ${message}`);
  const twice = '// a hack\n// for now\n';
  const longHeader = `${lines(15).join('\n')}\n`;

  it('lets a listed file keep its count and fails when it goes over', () => {
    expect(check(twice, { words: { 'a.ts': 2 } })).toEqual([]);
    expect(check(`${twice}\n// a workaround\n`, { words: { 'a.ts': 2 } })).toEqual([
      'excuse: a.ts: 3 excusing words (line 1 "hack", line 2 "for now", line 4 "workaround"); 2 allowed.',
    ]);
    expect(check(longHeader, { headers: { 'a.ts': 15 } })).toEqual([]);
    expect(check(`${lines(16).join('\n')}\n`, { headers: { 'a.ts': 15 } })).toEqual([
      'header: a.ts: the header is 16 lines; 15 allowed.',
    ]);
  });

  it('fails when a listed entry is no longer needed', () => {
    expect(check('// fine\n', { words: { 'a.ts': 1 } })).toEqual([
      'config: a.ts: has 0 excusing words, not 1; remove it from "words" in the config.',
    ]);
    expect(check('// a hack\n', { words: { 'a.ts': 2 } })).toEqual([
      'config: a.ts: has 1 excusing words, not 2; lower it to 1 in "words" in the config.',
    ]);
    expect(check('// short\n', { headers: { 'a.ts': 15 } })).toEqual([
      'config: a.ts: the header is 1 lines, not 15; remove it from "headers" in the config.',
    ]);
    expect(check(`${lines(14).join('\n')}\n`, { headers: { 'a.ts': 15 } })).toEqual([
      'config: a.ts: the header is 14 lines, not 15; lower it to 14 in "headers" in the config.',
    ]);
  });

  it('fails when a listed file is not checked', () => {
    expect(check('', { words: { 'gone.ts': 1 } }, true)).toEqual([
      'config: gone.ts: listed under "words" in the config but not checked.',
    ]);
    expect(check('', { headers: { 'gone.ts': 13 } })).toEqual([
      'config: gone.ts: listed under "headers" in the config but its header is not checked.',
    ]);
    // A file whose header is not limited cannot be listed for it.
    expect(check(longHeader, { headers: { 'a.ts': 15 } }, false)).toEqual([
      'config: a.ts: listed under "headers" in the config but its header is not checked.',
    ]);
  });
});
