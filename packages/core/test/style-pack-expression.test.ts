import { describe, expect, it } from 'vitest';
import { ExpressionError, parseExpression, parseTemplate } from '../src/style-packs/expression.ts';
import type { Expr } from '../src/style-packs/expression.ts';

/** The tree as a compact string, to see how it grouped. */
function show(expr: Expr): string {
  switch (expr.kind) {
    case 'num':
      return String(expr.value);
    case 'str':
      return `'${expr.value}'`;
    case 'colour':
      return expr.value;
    case 'bool':
      return String(expr.value);
    case 'null':
      return 'null';
    case 'name':
      return expr.name;
    case 'var':
      return `var(${expr.name})`;
    case 'unary':
      return `(${expr.op} ${show(expr.arg)})`;
    case 'binary':
      return `(${show(expr.left)} ${expr.op} ${show(expr.right)})`;
    case 'cond':
      return `(${show(expr.test)} ? ${show(expr.then)} : ${show(expr.otherwise)})`;
    case 'call':
      return `${expr.name}(${expr.args.map(show).join(', ')})`;
  }
}

const parsed = (source: string) => show(parseExpression(source));

describe('the expression parser', () => {
  it('groups by the documented precedence', () => {
    expect(parsed('1 + 2 * 3')).toBe('(1 + (2 * 3))');
    expect(parsed('1 - 2 - 3')).toBe('((1 - 2) - 3)');
    expect(parsed('a < b == c')).toBe('((a < b) == c)');
    expect(parsed('a or b and c')).toBe('(a or (b and c))');
    expect(parsed('a ?? b or c')).toBe('(a ?? (b or c))');
    expect(parsed('not a and b')).toBe('((not a) and b)');
    expect(parsed('-a * 2')).toBe('((- a) * 2)');
    expect(parsed('a ? b : c ? d : e')).toBe('(a ? b : (c ? d : e))');
    expect(parsed('hp < var(--low) / 100 ? var(--danger) : var(--fill)')).toBe(
      '((hp < (var(low) / 100)) ? var(danger) : var(fill))',
    );
  });

  it('reads literals with units, colours, texts and keywords', () => {
    expect(parsed('150ms')).toBe('150');
    expect(parsed('0.4s')).toBe('400');
    expect(parsed('50%')).toBe('0.5');
    expect(parsed('-8deg')).toBe('(- 8)');
    expect(parsed('#FFF')).toBe('#fff');
    expect(parsed('#ffffff00')).toBe('#ffffff00');
    expect(parsed("client == 'stable'")).toBe("(client == 'stable')");
    expect(parsed('true and not false ?? null')).toBe('((true and (not false)) ?? null)');
    expect(parseExpression('0.14em')).toEqual({ kind: 'num', value: 0.14, unit: 'em' });
  });

  it('keeps hyphens in names and needs spaces around a binary minus', () => {
    expect(parsed('out-quint')).toBe('out-quint');
    expect(parsed('a - b')).toBe('(a - b)');
    expect(() => parseExpression('a -b')).toThrow(/space on each side/);
    expect(() => parseExpression('a- b')).toThrow(/space on each side/);
    expect(parsed('a * -b')).toBe('(a * (- b))');
    expect(parsed('hitError.marks')).toBe('hitError.marks');
  });

  it('reads calls and gradient stops', () => {
    expect(parsed('clamp(a, 0, 1)')).toBe('clamp(a, 0, 1)');
    expect(parsed('linear-gradient(90deg, #fff, #ffffff00 80%)')).toBe(
      'linear-gradient(90, #fff, stop(#ffffff00, 0.8))',
    );
    expect(parsed('f()')).toBe('f()');
  });

  it('refuses what the language does not have', () => {
    for (const source of [
      '',
      '1 +',
      '(1',
      '1)',
      'a b',
      "'open",
      "'a\\b'",
      '--x',
      'var(x)',
      '#12',
      'a = 1',
      'a && b',
      '1 ? 2',
      'x.y.',
    ]) {
      expect(() => parseExpression(source), source).toThrow(ExpressionError);
    }
  });

  it('says what to write for a % or = that is not an operator, and lists the operators', () => {
    const operators =
      'the operators are +, - (with a space on each side), *, /, ==, !=, <, <=, >, >=, and, or, not, ?? and a ? b : c';
    expect(() => parseExpression('combo % 2')).toThrow(
      `has "%", which is not an operator (for a remainder write mod(a, b): % after a number makes a share of it (50% is 0.5)); ${operators}`,
    );
    expect(() => parseExpression('combo = 3')).toThrow(
      `has "=", which is not an operator (to compare write ==); ${operators}`,
    );
    expect(() => parseExpression('10% 3')).toThrow(
      'has something unexpected: "3" (for a remainder write mod(a, b): % after a number makes a share of it (50% is 0.5))',
    );
    expect(() => parseExpression('1 @ 2')).toThrow('has a character it cannot read: "@"');
  });

  it('applies the character, token and nesting limits', () => {
    expect(() => parseExpression('1'.repeat(513))).toThrow(/512/);
    expect(() => parseExpression(Array(101).fill('1').join(' + '))).toThrow(/200 tokens/);
    expect(() => parseExpression(`${'('.repeat(33)}1${')'.repeat(33)}`)).toThrow(/nested/);
    expect(parsed(`${'('.repeat(20)}1${')'.repeat(20)}`)).toBe('1');
  });
});

describe('text templates', () => {
  it('splits literal text and expressions', () => {
    const parts = parseTemplate('UR {fixed(hitError.unstableRate ?? 0, 2)} ms');
    expect(parts).toHaveLength(3);
    expect(parts[0]).toEqual({ literal: 'UR ' });
    expect(parts[2]).toEqual({ literal: ' ms' });
  });

  it('writes braces doubled and refuses stray ones', () => {
    expect(parseTemplate('{{a}}')).toEqual([{ literal: '{a}' }]);
    expect(() => parseTemplate('{a')).toThrow(ExpressionError);
    expect(() => parseTemplate('a}')).toThrow(ExpressionError);
    expect(() => parseTemplate('{}')).toThrow(ExpressionError);
  });
});
