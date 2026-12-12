// Reads the modules a source file imports, for the checks in scripts/, with a real parser (oxc,
// the one knip uses), so nothing in a string, a regular expression, a comment or a template
// literal is mistaken for an import and no import is lost behind one. Read: `import ... from`,
// `import type`, `import 'x'`, `export ... from`, `import x = require('x')`, `require('x')`, a
// dynamic `import()` (also inside a template literal's `${}`) and the type `import('x').T`.
// Not read, as nothing can tell where they point: a specifier that is computed (reported with a
// null `specifier`), `vi.mock('x')` and `import.meta.glob`.
import { parseSync } from 'oxc-parser';

/**
 * Parses with the parser's raw transfer of the syntax tree, which is about three times faster than
 * reading it as objects, and without it where the platform does not support it.
 */
function parse(file, text) {
  try {
    return parseSync(file, text, { experimentalRawTransfer: true });
  } catch {
    return parseSync(file, text);
  }
}

/** The string a node of the syntax tree holds: a literal, or a template without an expression. */
function stringOf(node) {
  if (node === null || node === undefined) return null;
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) {
    return node.quasis[0].value.cooked;
  }
  if (node.type === 'TSLiteralType') return stringOf(node.literal);
  return null;
}

/**
 * Every module a file imports, in source order. A specifier that is computed is `null`.
 * @param {string} text the contents of the file (line endings of either kind)
 * @param {string} [file] its name; the extension tells TypeScript from JavaScript and JSX
 * @returns {{ specifier: string | null; line: number; kind: 'static' | 'reexport' | 'side-effect' | 'dynamic' | 'require' }[]}
 * @throws {Error} when the file cannot be parsed, naming it
 */
export function findImports(text, file = 'file.ts') {
  const parsed = parse(file, text);
  if (parsed.errors.length > 0) {
    throw new Error(`${file} cannot be parsed: ${parsed.errors[0].message}`);
  }
  const found = [];
  const add = (node, source, kind) => {
    found.push({ specifier: stringOf(source), at: node.start, kind });
  };
  const visit = (node) => {
    if (node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const child of node) visit(child);
      return;
    }
    switch (node.type) {
      case 'ImportDeclaration':
        add(node, node.source, node.specifiers.length === 0 ? 'side-effect' : 'static');
        break;
      case 'ExportNamedDeclaration':
      case 'ExportAllDeclaration':
        if (node.source !== null && node.source !== undefined) add(node, node.source, 'reexport');
        break;
      case 'ImportExpression':
        add(node, node.source, 'dynamic');
        break;
      case 'TSImportType':
        add(node, node.argument ?? node.source, 'dynamic');
        break;
      case 'TSExternalModuleReference':
        add(node, node.expression, 'require');
        break;
      case 'CallExpression':
        if (node.callee.type === 'Identifier' && node.callee.name === 'require') {
          add(node, node.arguments[0], 'require');
        }
        break;
      default:
    }
    for (const key in node) {
      const child = node[key];
      if (typeof child === 'object' && child !== null) visit(child);
    }
  };
  visit(parsed.program);
  const lineStarts = [0];
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) lineStarts.push(i + 1);
  const lineOf = (offset) => {
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (lineStarts[mid] <= offset) low = mid;
      else high = mid - 1;
    }
    return low + 1;
  };
  return found
    .sort((a, b) => a.at - b.at)
    .map(({ specifier, at, kind }) => ({ specifier, line: lineOf(at), kind }));
}
