import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  COMMENT_LINES,
  checkComments,
  findExcuses,
  HEADER_LINES,
  headerLength,
  LINKED_LINES,
  listFiles,
  longComments,
} from '../check-comments.mjs';

const words = (text: string, file?: string) =>
  findExcuses(text, file).map(({ line, word }) => `${line}:${word}`);
const lines = (count: number) => Array.from({ length: count }, (_, i) => `// line ${i + 1}`);
const noConfig = { headers: {}, comments: {}, words: {} };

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
    // A compound that only starts or ends with the phrase is another word.
    expect(words('// the for now-playing card, a for-the-time-being-less rule')).toEqual([]);
    expect(words('// the card for being-late')).toEqual([]);
    expect(words('// a for-now fix, a for-the-time-being fix')).toEqual([
      '1:for now',
      '1:for the time being',
    ]);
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
    // The link may be anywhere in the comment, before the word too.
    expect(words('// see https://example.org/bug\n// a workaround')).toEqual([]);
    // The link must be in the same comment: a blank line or code between ends the run.
    expect(words('// see https://example.org\n\n// a workaround')).toEqual(['3:workaround']);
    expect(words('// see https://example.org\nconst a = 1; // a workaround')).toEqual([
      '2:workaround',
    ]);
  });

  it('needs a real address to leave a comment alone, not the bare text', () => {
    expect(words('// a workaround, https:// is the scheme')).toEqual(['1:workaround']);
    expect(words('// a workaround (https://localhost-less https://)')).toEqual(['1:workaround']);
    expect(words('// a workaround, see http://example.org/bug')).toEqual(['1:workaround']);
    expect(words('// a workaround, see https://example.org')).toEqual([]);
    expect(words('// a workaround, see https://github.com/a/b/issues/1.')).toEqual([]);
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

describe('the check for C# files', () => {
  it('reads C# comments for excusing words and leaves its strings alone', () => {
    const text = [
      'using System;',
      '',
      '/// <summary>A hack.</summary>',
      'internal static class A',
      '{',
      '    private const string B = "a workaround // for now";',
      '    // for now',
      '}',
    ].join('\n');
    expect(words(text, 'a.cs')).toEqual(['3:hack', '7:for now']);
  });

  it('takes a doc comment above a class after the usings as no part of the header', () => {
    const text = [
      '// The header.',
      'using System;',
      '',
      '/// <summary>',
      '/// One.',
      '/// Two.',
      '/// Three.',
      '/// Four.',
      '/// </summary>',
      'internal static class A {}',
    ].join('\n');
    expect(headerLength(text, 'a.cs')).toBe(1);
    expect(longComments(text, 'a.cs')).toEqual([{ line: 4, lines: 4 }]);
  });
});

describe('the doc comment of the first statement', () => {
  it('leaves out a /// doc comment right above the first statement after a header', () => {
    const text =
      '// The header.\n\n/// <summary>\n/// One.\n/// Two.\n/// </summary>\ninternal class A {}\n';
    expect(headerLength(text, 'a.cs')).toBe(1);
    expect(headerLength(text.replaceAll('///', '//'), 'a.cs')).toBe(3);
    expect(headerLength('// a\n\n/// One.\n/// Two.\nexport function f() {}\n')).toBe(1);
  });

  it('keeps a doc comment right above a using or an import in the header', () => {
    expect(headerLength('// The header.\n\n/// One.\n/// Two.\nusing System;\n', 'a.cs')).toBe(3);
    expect(headerLength("// The header.\n\n/** One. */\nimport a from 'a';\n")).toBe(2);
    // A word that only starts with "using" is no using.
    expect(headerLength('// The header.\n\n/// One.\nusingly();\n', 'a.cs')).toBe(1);
  });
});

describe('the files the check reads', () => {
  it('limits the sources of packages, helpers and scripts, and reads their tests for words', async () => {
    const base = await mkdtemp(path.join(tmpdir(), 'comment-check-'));
    try {
      const files = [
        'packages/core/src/a/b.ts',
        'packages/core/test/c.test.ts',
        'packages/core/node_modules/d/e.js',
        'packages/core/notes.ts',
        'helpers/made-up/src/Deep/Folder/F.cs',
        'helpers/made-up/tools/G.cs',
        'helpers/made-up/tests/H.cs',
        'helpers/made-up/src/bin/I.cs',
        'helpers/made-up/src/obj/J.cs',
        'helpers/made-up/src/K.txt',
        'scripts/l.mjs',
        'scripts/test/m.test.ts',
        'e2e/n.e2e.ts',
        'test-support/o.ts',
      ];
      for (const file of files) {
        await mkdir(path.dirname(path.join(base, file)), { recursive: true });
        await writeFile(path.join(base, file), '');
      }
      const listed = await listFiles(base);
      expect(Object.fromEntries(listed.map(({ file, limited }) => [file, limited]))).toEqual({
        'packages/core/src/a/b.ts': true,
        'packages/core/test/c.test.ts': false,
        'helpers/made-up/src/Deep/Folder/F.cs': true,
        'helpers/made-up/tools/G.cs': true,
        'helpers/made-up/tests/H.cs': false,
        'scripts/l.mjs': true,
        'scripts/test/m.test.ts': false,
        'e2e/n.e2e.ts': false,
        'test-support/o.ts': false,
      });
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });
});

describe('the lines a comment counts', () => {
  it('counts the lines that hold words, not the delimiters or empty lines', () => {
    expect(headerLength('/**\n * a\n * b\n */\nexport {};\n')).toBe(2);
    expect(headerLength('/*\n * a\n *\n * b\n */\nexport {};\n')).toBe(2);
    expect(headerLength('// a\n//\n// b\nexport {};\n')).toBe(2);
    expect(headerLength('/** One line. */\n\nexport {};\n')).toBe(1);
  });

  it('does not count tool directives, C# doc tags alone or JSDoc lines that only give a type', () => {
    expect(headerLength('// @ts-nocheck\n// biome-ignore lint/x: a reason\nexport {};\n')).toBe(0);
    expect(headerLength('/// <reference types="vite/client" />\nexport {};\n')).toBe(0);
    expect(headerLength('/// <summary>\n/// One.\n/// </summary>\nusing A;\n', 'a.cs')).toBe(1);
    expect(headerLength('/// <summary>One.</summary>\nusing A;\n', 'a.cs')).toBe(1);
    const typed = [
      'const a = 1;',
      '/**',
      ' * One.',
      ' * @param {{ a: { b: string } }} input',
      ' * @param {string} [name]',
      ' * @returns {number}',
      ' * @template T',
      ' */',
    ].join('\n');
    expect(longComments(typed)).toEqual([]);
    // A tag with words is a line of text.
    expect(
      longComments(`${typed}\n\n/**\n * a\n * b\n * @param {string} c the name\n */\n`),
    ).toEqual([]);
    expect(
      longComments('const a = 1;\n/**\n * a\n * b\n * c\n * @returns {number} the count\n */\n'),
    ).toEqual([{ line: 2, lines: 4 }]);
  });

  it('gives a comment that links its source six lines, and a header no more than two', () => {
    const long = (count: number, extra: string) =>
      `const a = 1;\n/**\n${lines(count).join('\n').replaceAll('//', ' *')}\n * ${extra}\n */\n`;
    expect(LINKED_LINES).toBe(6);
    expect(longComments(long(3, 'd'))).toEqual([{ line: 2, lines: 4 }]);
    expect(longComments(long(5, 'see https://example.org/rule'))).toEqual([]);
    expect(longComments(long(6, 'see https://example.org/rule'))).toEqual([{ line: 2, lines: 7 }]);
    // The link does not lift the header's limit.
    const header = `${lines(12).join('\n')}\n// see https://example.org\nexport {};\n`;
    expect(headerLength(header)).toBe(13);
    expect(
      checkComments({
        checked: new Map([['a.ts', { text: header, limited: true }]]),
        config: noConfig,
      }),
    ).toEqual([{ kind: 'length', message: 'a.ts: the header is 13 lines; 2 allowed.' }]);
  });

  it('does not count the lines of a licence notice that name the copyright and the licence', () => {
    const notice = '// Copyright (c) A Made-up Team.\n// Licensed under the MIT Licence.\n';
    expect(headerLength(`${notice}export {};\n`)).toBe(0);
    expect(headerLength(`// From the made-up engine.\n${notice}// a\nexport {};\n`)).toBe(2);
    expect(
      headerLength(`// Copyright (c) A Made-up Team, MIT Licence.\n\n// a\n// b\nexport {};\n`),
    ).toBe(2);
    // The other lines of the notice count against the normal limit.
    const withText = `const a = 1;\n// Copyright (c) A Made-up Team, MIT Licence.\n${lines(3).join('\n')}\n`;
    expect(longComments(withText)).toEqual([]);
    expect(longComments(`${withText}// line 4\n`)).toEqual([{ line: 2, lines: 4 }]);
    // Both words are needed for a line to be free.
    const copyrightOnly = `const a = 1;\n// Copyright (c) A Made-up Team.\n${lines(3).join('\n')}\n`;
    expect(longComments(copyrightOnly)).toEqual([{ line: 2, lines: 4 }]);
  });

  it('counts a line of text once for every hundred characters', () => {
    const code = 'const a = 1;\n';
    const words = (length: number) => 'w'.repeat(length);
    expect(longComments(`${code}// ${words(100)}\n// b\n// c\n`)).toEqual([]);
    expect(longComments(`${code}// ${words(101)}\n// b\n// c\n`)).toEqual([{ line: 2, lines: 4 }]);
    expect(longComments(`${code}/* ${words(350)} */\n`)).toEqual([{ line: 2, lines: 4 }]);
    expect(headerLength(`// ${words(250)}\nexport {};\n`)).toBe(3);
  });

  it('counts the reason after a tool directive when it is long', () => {
    const reason = (length: number) => `${'r'.repeat(length - 1)}.`;
    expect(headerLength(`// @ts-expect-error ${reason(60)}\nexport {};\n`)).toBe(0);
    expect(headerLength(`// @ts-expect-error ${reason(61)}\nexport {};\n`)).toBe(1);
    expect(headerLength(`// @ts-expect-error -- ${reason(61)}\nexport {};\n`)).toBe(1);
    expect(
      headerLength(`// biome-ignore lint/style/noNonNullAssertion: ${reason(60)}\nexport {};\n`),
    ).toBe(0);
    expect(
      headerLength(`// biome-ignore lint/style/noNonNullAssertion: ${reason(61)}\nexport {};\n`),
    ).toBe(1);
    expect(headerLength(`// biome-ignore lint: ${reason(150)}\nexport {};\n`)).toBe(2);
    expect(headerLength('// prettier-ignore\nexport {};\n')).toBe(0);
  });
});

describe('reading the comments of JavaScript and TypeScript', () => {
  const code = 'export const a = 1;\n';

  it('finds a comment after a regular expression that holds a backtick or a quote', () => {
    for (const regex of ['/[`]/', "/'/", '/"/', '/[/]/']) {
      const text = `${code}const r = ${regex};\n${lines(4).join('\n')}\nconst b = 2;\n`;
      expect(longComments(text)).toEqual([{ line: 3, lines: 4 }]);
    }
    expect(words('const r = /[`]/;\n// a workaround\n')).toEqual(['2:workaround']);
  });

  it('does not take the slashes of a regular expression for a comment', () => {
    expect(words('const r = /a\\/*hack*/;\nconst s = 1;\n')).toEqual([]);
    expect(words('const r = /\\/\\/ for now/;\n')).toEqual([]);
    expect(
      longComments(`${code}const r = /a\\/*b/;\nconst c = 1;\n${lines(3).join('\n')}\n`),
    ).toEqual([]);
  });

  it('reads a comment inside a template literal expression and not the literal itself', () => {
    const text = ['const t = `// a hack $', '{f(/* for now */ 1)}`;\n'].join('');
    expect(words(text)).toEqual(['1:for now']);
  });

  it('names a file that cannot be parsed', () => {
    expect(() => headerLength('const = ;\n', 'broken.ts')).toThrow('broken.ts cannot be parsed');
  });
});

describe('reading the comments of C#', () => {
  it('reads a verbatim string to its closing quote, with no escapes', () => {
    expect(words('var p = @"C:\\dir\\"; // a hack\n', 'a.cs')).toEqual(['1:hack']);
    expect(words('var p = $@"C:\\{d}\\"; // a hack\n', 'a.cs')).toEqual(['1:hack']);
    expect(words('var p = @"two\n// a hack\nlines";\n', 'a.cs')).toEqual([]);
    expect(words('var p = @"a ""// hack"" b"; // for now\n', 'a.cs')).toEqual(['1:for now']);
  });

  it('reads a raw string to as many quotes as it starts with', () => {
    expect(words('var p = """\n  // a hack\n  """;\n// for now\n', 'a.cs')).toEqual(['4:for now']);
    expect(words('var p = """"a """ // hack"""";\n', 'a.cs')).toEqual([]);
    expect(words('var p = $"""{x} // hack""";\n', 'a.cs')).toEqual([]);
  });
});

describe('the check for long module headers', () => {
  it('counts the lines of a line-comment header, a block header and a doc header', () => {
    expect(headerLength(`${lines(5).join('\n')}\nimport a from 'a';\n`)).toBe(5);
    expect(headerLength('/*\n * a\n * b\n */\nexport {};\n')).toBe(2);
    expect(headerLength('/** One line. */\n\nexport {};\n')).toBe(1);
  });

  it('counts every comment before the first statement, not only the first block', () => {
    expect(
      headerLength(`${lines(12).join('\n')}\n\n${lines(30).join('\n')}\nimport a from 'a';\n`),
    ).toBe(42);
    // A short pragma first, a long header after it.
    expect(headerLength(`// @ts-nocheck\n\n${lines(14).join('\n')}\nexport {};\n`)).toBe(14);
    expect(headerLength('/* a */\n\n/* b\n * c */\n\nexport {};\n')).toBe(3);
    expect(headerLength('\n\n// after blank lines\n// two\nexport {};')).toBe(2);
  });

  it('does not count a comment after the first statement', () => {
    expect(headerLength(`import a from 'a';\n${lines(20).join('\n')}\n`)).toBe(0);
    expect(
      headerLength(`${lines(3).join('\n')}\nimport a from 'a';\n${lines(20).join('\n')}\n`),
    ).toBe(3);
    expect(headerLength("'use strict';\n// after the statement\n")).toBe(0);
  });

  it("leaves out the first statement's own doc comment only after an earlier comment", () => {
    expect(
      headerLength(`${lines(5).join('\n')}\n\n/** Doc of f. */\nexport function f() {}\n`),
    ).toBe(5);
    expect(headerLength('// a header\n\n/**\n * Doc of f.\n */\nexport function f() {}\n')).toBe(1);
    expect(
      headerLength(
        `${lines(5).join('\r\n')}\r\n\r\n/** Doc of f. */\r\nexport function f() {}\r\n`,
      ),
    ).toBe(5);
    // A blank line between the comment and the statement: it is not the statement's doc.
    expect(headerLength('/** Not attached. */\n\nexport function f() {}\n')).toBe(1);
    // A line-comment run right above the statement is part of the header.
    expect(headerLength('// a\n// b\nexport {};\n')).toBe(2);
  });

  it('counts a block comment that is the only one above the first statement as the header', () => {
    const doc = (count: number, eol = '\n') =>
      `/**${eol}${Array.from({ length: count }, (_, i) => ` * line ${i + 1}`).join(eol)}${eol} */${eol}`;
    expect(headerLength(`${doc(28)}export const a = 1;\n`)).toBe(28);
    expect(headerLength(`${doc(28, '\r\n')}export const a = 1;\r\n`)).toBe(28);
    for (const statement of [
      'export {};',
      'export function f() {}',
      "export * from 'a';",
      "'use strict';",
    ]) {
      expect(headerLength(`${doc(14)}${statement}\n`)).toBe(14);
    }
    expect(headerLength('/** One line. */\nexport function f() {}\n')).toBe(1);
    expect(headerLength('/** One line. */\r\nexport function f() {}\r\n')).toBe(1);
    // A block header right above an import is a header as well.
    expect(headerLength("/**\n * A header.\n */\nimport a from 'a';\n")).toBe(1);
    // A word that only starts with "import" is not an import.
    expect(headerLength('// a\n\n/** Doc of important. */\nimportant();\n')).toBe(1);
  });

  it('skips a shebang line and a byte order mark', () => {
    expect(headerLength(`#!/usr/bin/env node\n${lines(4).join('\n')}\n`)).toBe(4);
    expect(headerLength(`﻿${lines(4).join('\n')}\n`)).toBe(4);
  });

  it('counts a header with Windows line endings the same', () => {
    expect(headerLength(`${lines(13).join('\r\n')}\r\nexport {};\r\n`)).toBe(13);
    expect(headerLength('/**\r\n * a\r\n */\r\n\r\nexport {};')).toBe(1);
  });

  it('fails above two lines and passes at two', () => {
    const check = (text: string, limited = true) =>
      checkComments({ checked: new Map([['a.ts', { text, limited }]]), config: noConfig });
    expect(HEADER_LINES).toBe(2);
    expect(check('// a\n// b\nexport {};\n')).toEqual([]);
    expect(check('/**\n * a\n * b\n */\nexport {};\n')).toEqual([]);
    expect(check('// a\n// b\n// c\nexport {};\n')).toEqual([
      { kind: 'length', message: 'a.ts: the header is 3 lines; 2 allowed.' },
    ]);
    // A split into two comments does not escape the limit.
    expect(check('// a\n// b\n\n/* c */\nexport {};\n').map(({ kind }) => kind)).toEqual([
      'length',
    ]);
    // Files whose comments are not limited (tests) are read for words only.
    expect(check(`${lines(20).join('\n')}\n`, false)).toEqual([]);
  });
});

describe('the check for long comments', () => {
  const check = (text: string, limited = true) =>
    checkComments({ checked: new Map([['a.ts', { text, limited }]]), config: noConfig }).map(
      ({ kind, message }) => `${kind}: ${message}`,
    );
  const code = 'export const a = 1;\n';

  it('passes a comment of three lines and fails one of four', () => {
    expect(COMMENT_LINES).toBe(3);
    expect(check(`${code}${lines(3).join('\n')}\nconst b = 2;\n`)).toEqual([]);
    expect(check(`${code}/**\n * a\n * b\n * c\n */\nconst b = 2;\n`)).toEqual([]);
    expect(check(`${code}${lines(4).join('\n')}\nconst b = 2;\n`)).toEqual([
      'length: a.ts: 1 comment over the limit (line 2: 4), 4 lines in all; 0 allowed.',
    ]);
  });

  it('reads each comment on its own: a blank line or code between ends a run', () => {
    expect(check(`${code}${lines(3).join('\n')}\n\n${lines(3).join('\n')}\n`)).toEqual([]);
    expect(longComments(`${code}${lines(2).join('\n')}\nconst b = 2; // c\n// d\n`)).toEqual([]);
    expect(
      check(`${code}${lines(4).join('\n')}\nconst b = 2;\n/*\n${lines(5).join('\n')}\n*/\n`),
    ).toEqual([
      'length: a.ts: 2 comments over the limit (line 2: 4, line 7: 5), 9 lines in all; 0 allowed.',
    ]);
  });

  it('reads comments with no empty line between them as one, whatever their style', () => {
    const block = '/*\n * a\n * b\n * c\n */';
    expect(longComments(`${code}${block}\n${lines(3).join('\n')}\n`)).toEqual([
      { line: 2, lines: 6 },
    ]);
    expect(longComments(`${code}${lines(3).join('\n')}\n/** d */ /* e */\n`)).toEqual([
      { line: 2, lines: 4 },
    ]);
    expect(longComments(`${code}/** a\n * b */\n/** c\n * d */\n`)).toEqual([
      { line: 2, lines: 4 },
    ]);
    expect(longComments(`${code}${block}\r\n${lines(3).join('\r\n')}\r\n`)).toEqual([
      { line: 2, lines: 6 },
    ]);
    // An empty line keeps them apart.
    expect(longComments(`${code}${block}\n\n${lines(3).join('\n')}\n`)).toEqual([]);
    expect(longComments(`${code}${block}\n  \n${lines(3).join('\n')}\n`)).toEqual([]);
  });

  it('checks a comment inside a function and a doc comment right above the first statement', () => {
    const inside = `${code}function f() {\n  // a\n  // b\n  // c\n  // d\n  return 1;\n}\n`;
    expect(longComments(inside)).toEqual([{ line: 3, lines: 4 }]);
    const doc = `// a header\n\n/**\n * a\n * b\n * c\n * d\n */\nexport function f() {}\n`;
    expect(headerLength(doc)).toBe(1);
    expect(longComments(doc)).toEqual([{ line: 3, lines: 4 }]);
  });

  it('leaves tests alone', () => {
    expect(check(`${code}${lines(10).join('\n')}\n`, false)).toEqual([]);
  });
});

describe('the exceptions in the config', () => {
  const check = (text: string, config: Partial<typeof noConfig>, limited = true) =>
    checkComments({
      checked: new Map([['a.ts', { text, limited }]]),
      config: { ...noConfig, ...config },
    }).map(({ kind, message }) => `${kind}: ${message}`);
  const twice = '// a hack\n// for now\n';
  const longHeader = `${lines(15).join('\n')}\n`;
  const longComment = (count: number) => `export {};\n${lines(count).join('\n')}\n`;

  it('lets a listed file keep its count and fails when it goes over', () => {
    expect(check(twice, { words: { 'a.ts': 2 } })).toEqual([]);
    expect(check(`${twice}\n// a workaround\n`, { words: { 'a.ts': 2 } }, false)).toEqual([
      'excuse: a.ts: 3 excusing words (line 1 "hack", line 2 "for now", line 4 "workaround"); 2 allowed.',
    ]);
    expect(check(longHeader, { headers: { 'a.ts': 15 } })).toEqual([]);
    expect(check(`${lines(16).join('\n')}\n`, { headers: { 'a.ts': 15 } })).toEqual([
      'length: a.ts: the header is 16 lines; 15 allowed.',
    ]);
    expect(check(longComment(6), { comments: { 'a.ts': 6 } })).toEqual([]);
    expect(check(longComment(7), { comments: { 'a.ts': 6 } })).toEqual([
      'length: a.ts: 1 comment over the limit (line 2: 7), 7 lines in all; 6 allowed.',
    ]);
    // A second long comment counts against the same total.
    expect(
      check(`${longComment(4)}const b = 1;\n${lines(4).join('\n')}\n`, { comments: { 'a.ts': 4 } }),
    ).toEqual([
      'length: a.ts: 2 comments over the limit (line 2: 4, line 7: 4), 8 lines in all; 4 allowed.',
    ]);
  });

  it('fails when a listed entry is no longer needed', () => {
    expect(check('// fine\n', { words: { 'a.ts': 1 } })).toEqual([
      'config: a.ts: has 0 excusing words, not 1; remove it from "words" in comment-check.config.json.',
    ]);
    expect(check('// a hack\n', { words: { 'a.ts': 2 } })).toEqual([
      'config: a.ts: has 1 excusing words, not 2; lower it to 1 in "words" in comment-check.config.json.',
    ]);
    expect(check('// short\n', { headers: { 'a.ts': 15 } })).toEqual([
      'config: a.ts: the header is 1 lines, not 15; remove it from "headers" in comment-check.config.json.',
    ]);
    expect(check(`${lines(14).join('\n')}\n`, { headers: { 'a.ts': 15 } })).toEqual([
      'config: a.ts: the header is 14 lines, not 15; lower it to 14 in "headers" in comment-check.config.json.',
    ]);
    expect(check(longComment(3), { comments: { 'a.ts': 5 } })).toEqual([
      'config: a.ts: its comments over the limit have 0 lines in all, not 5; remove it from "comments" in comment-check.config.json.',
    ]);
    expect(check(longComment(4), { comments: { 'a.ts': 5 } })).toEqual([
      'config: a.ts: its comments over the limit have 4 lines in all, not 5; lower it to 4 in "comments" in comment-check.config.json.',
    ]);
  });

  it('fails when a listed header is within the limit anyway', () => {
    expect(check('// a\n// b\n', { headers: { 'a.ts': HEADER_LINES } })).toEqual([
      'config: a.ts: a header of 2 lines or fewer is within the limit; remove it from "headers" in comment-check.config.json.',
    ]);
    expect(check('// short\n', { headers: { 'a.ts': 1 } })).toEqual([
      'config: a.ts: a header of 2 lines or fewer is within the limit; remove it from "headers" in comment-check.config.json.',
    ]);
  });

  it('fails when a listed file is not checked', () => {
    expect(check('', { words: { 'gone.ts': 1 } }, true)).toEqual([
      'config: gone.ts: listed under "words" in comment-check.config.json but not checked.',
    ]);
    expect(check('', { headers: { 'gone.ts': 13 } })).toEqual([
      'config: gone.ts: no such file is checked; remove it from "headers" in comment-check.config.json, or give its entry the file\'s new name.',
    ]);
    expect(check('', { comments: { 'gone.ts': 4 } })).toEqual([
      'config: gone.ts: no such file is checked; remove it from "comments" in comment-check.config.json, or give its entry the file\'s new name.',
    ]);
    // A file whose comments are not limited cannot be listed for them.
    expect(check(longHeader, { headers: { 'a.ts': 15 } }, false)).toEqual([
      'config: a.ts: listed under "headers" in comment-check.config.json but its comments are not limited.',
    ]);
  });
});
