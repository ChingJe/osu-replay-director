import { describe, expect, it } from 'vitest';
import { blanked } from '../source-text.mjs';

describe('blanked', () => {
  it('keeps every position, also after a quote that is not closed on its line', () => {
    const texts = [
      "s.replace(/'/g, \"\\\\'\");\nawait import('electron');\n",
      'const a = /"/;\nconst b = 1;\n',
      "const c = 'closed'; // note\nconst d = `a\nb`;\n",
      "const e = 'open\r\nnext();\r\n",
    ];
    for (const text of texts) {
      const out = blanked(text);
      expect(out).toHaveLength(text.length);
      expect([...out].map((c) => c === '\n')).toEqual([...text].map((c) => c === '\n'));
    }
  });

  it('blanks the contents of comments and closed strings, not the code', () => {
    expect(blanked("a('xy'); // c")).toBe("a('  ');     ");
  });

  it('reads C# verbatim and raw strings only when asked', () => {
    const verbatim = 'a(@"C:\\"); // c\n';
    expect(blanked(verbatim, undefined, { csharp: true })).toBe('a(@"   ");     \n');
    // Without the option the quote after the backslash is escaped, as in JavaScript.
    expect(blanked(verbatim)).toBe(`a(@"${' '.repeat(verbatim.length - 5)}\n`);
    const raw = 'a("""\n// x\n"""); // c\n';
    expect(blanked(raw, undefined, { csharp: true })).toBe('a("  \n    \n  ");     \n');
    const comments = (options?: { csharp: boolean }) => {
      const found: string[] = [];
      blanked(raw, (start, end) => found.push(raw.slice(start, end)), options);
      return found;
    };
    expect(comments({ csharp: true })).toEqual(['// c']);
    expect(comments()).toEqual(['// x']);
  });
});
