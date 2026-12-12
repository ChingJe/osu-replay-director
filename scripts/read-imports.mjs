// Reads the module specifiers a source file imports, for the checks in scripts/: every
// `import ... from`, `import 'x'`, `import type`, `export ... from` and dynamic `import()`.
import { blanked } from './source-text.mjs';

/** A statement that names its module after `from`: the part before it holds no quote or bracket of a call. */
const FROM_IMPORT = /\bimport\s+(?:type\s+|typeof\s+)?[^'"`;()=]*?\bfrom\s*(['"])/g;
const RE_EXPORT = /\bexport\s+(?:type\s+)?(?:\{[^}'"`]*\}|\*(?:\s+as\s+[\w$]+)?)\s*from\s*(['"])/g;
const SIDE_EFFECT_IMPORT = /\bimport\s*(['"])/g;
const DYNAMIC_IMPORT = /\bimport\s*\(\s*(['"])/g;

/**
 * Every module a file imports, in source order.
 * @param {string} text the contents of the file (line endings of either kind)
 * @returns {{ specifier: string; line: number; kind: 'static' | 'reexport' | 'side-effect' | 'dynamic' }[]}
 */
export function findImports(text) {
  // Comments and the contents of strings are blanked, so an import that is written in a comment
  // or in a string is not one; the specifier itself is read from the original text.
  const code = blanked(text);
  const found = [];
  const add = (pattern, kind) => {
    for (const match of code.matchAll(pattern)) {
      const quoteAt = match.index + match[0].length - 1;
      const end = text.indexOf(text[quoteAt], quoteAt + 1);
      if (end === -1) continue;
      const line = text.slice(0, match.index).split('\n').length;
      found.push({ specifier: text.slice(quoteAt + 1, end), line, at: match.index, kind });
    }
  };
  add(FROM_IMPORT, 'static');
  add(RE_EXPORT, 'reexport');
  add(SIDE_EFFECT_IMPORT, 'side-effect');
  add(DYNAMIC_IMPORT, 'dynamic');
  return found
    .sort((a, b) => a.at - b.at)
    .map(({ specifier, line, kind }) => ({ specifier, line, kind }));
}
