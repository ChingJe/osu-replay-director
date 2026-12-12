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
});
