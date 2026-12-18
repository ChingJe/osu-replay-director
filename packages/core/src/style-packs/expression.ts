/**
 * The expression language of style packs: a small, closed subset of what CSS `calc()` and
 * custom properties offer. An expression is parsed once, at install, into a tree ({@link Expr});
 * it has no loops, no recursion, no assignment and no way to call anything but the functions
 * the checker lists, so evaluating it costs a bounded amount and can never hang an export.
 *
 * Operators, from the loosest binding to the tightest: `a ? b : c`, `??`, `or`, `and`,
 * `==` `!=`, `<` `<=` `>` `>=`, `+` `-`, `*` `/`, then `not` and the minus sign. A binary `-`
 * needs a space on each side, as in CSS `calc()`, because names may contain a hyphen
 * (`out-quint`, `linear-gradient`).
 *
 * Literals are numbers (with an optional unit: `ms`, `s`, `deg`, `px`, `em`, `%`), single-quoted
 * texts, `#rgb`, `#rrggbb` and `#rrggbbaa` colours, `true`, `false` and `null`. A number with a
 * unit is normalised: time to milliseconds, `%` to a fraction (`50%` is 0.5).
 */

import { STOP_FUNCTION } from './catalogue-functions.ts';
import { STYLE_PACK_LIMITS } from '../styles/style-pack-limits.ts';

export type BinaryOp =
  '+' | '-' | '*' | '/' | '<' | '<=' | '>' | '>=' | '==' | '!=' | 'and' | 'or' | '??';

export type Expr =
  | { kind: 'num'; value: number; unit: Unit | null }
  | { kind: 'str'; value: string }
  | { kind: 'colour'; value: string }
  | { kind: 'bool'; value: boolean }
  | { kind: 'null' }
  /** A name: a value (`hp`), a theme entry (`theme.accent`), `item.offset`, or an easing. */
  | { kind: 'name'; name: string }
  /** `var(--radius)`: a parameter or a variable of the pack. */
  | { kind: 'var'; name: string }
  | { kind: 'unary'; op: '-' | 'not'; arg: Expr }
  | { kind: 'binary'; op: BinaryOp; left: Expr; right: Expr }
  | { kind: 'cond'; test: Expr; then: Expr; otherwise: Expr }
  | { kind: 'call'; name: string; args: Expr[] };

export type Unit = 'ms' | 's' | 'deg' | 'px' | 'em' | '%';

/** Thrown by the parser; the message says what is wrong, without the expression's text. */
export class ExpressionError extends Error {}

type Token =
  | { type: 'num'; value: number; unit: Unit | null; spaceBefore: boolean; spaceAfter: boolean }
  | { type: 'str'; value: string; spaceBefore: boolean; spaceAfter: boolean }
  | { type: 'colour'; value: string; spaceBefore: boolean; spaceAfter: boolean }
  | { type: 'name'; value: string; spaceBefore: boolean; spaceAfter: boolean }
  | { type: 'cssvar'; value: string; spaceBefore: boolean; spaceAfter: boolean }
  | { type: 'op'; value: string; spaceBefore: boolean; spaceAfter: boolean }
  | { type: 'end'; value: ''; spaceBefore: boolean; spaceAfter: boolean };

const NAME_PART = '[A-Za-z_][A-Za-z0-9_]*';
const NAME = new RegExp(`^${NAME_PART}(?:-[A-Za-z0-9_]+)*(?:\\.${NAME_PART})*`);
const CSS_VAR = /^--[a-z][a-zA-Z0-9]{0,31}/;
const NUMBER = /^\d+(?:\.\d+)?/;
const UNIT = /^(?:ms|s|deg|px|em|%)(?![A-Za-z0-9_])/;
const COLOUR = /^#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![0-9A-Za-z])/;
const OPERATORS = [
  '??',
  '<=',
  '>=',
  '==',
  '!=',
  '<',
  '>',
  '+',
  '-',
  '*',
  '/',
  '(',
  ')',
  ',',
  '?',
  ':',
];
const WORD_OPERATORS = new Set(['and', 'or', 'not']);

/** The operators there are, as a message about a character that is none lists them. */
const OPERATOR_LIST =
  '+, - (with a space on each side), *, /, ==, !=, <, <=, >, >=, and, or, not, ?? and a ? b : c';

/** What to write for a remainder: `%` after a number is a share of it. */
const REMAINDER =
  'for a remainder write mod(a, b): % after a number makes a share of it (50% is 0.5)';

/** Characters that look like an operator of another language, and what to write instead. */
const NOT_OPERATORS: Readonly<Record<string, string>> = {
  '%': REMAINDER,
  '=': 'to compare write ==',
  '!': 'write not, or != to compare',
  '&': 'write and',
  '|': 'write or',
  '^': 'there is no power: multiply the number by itself',
};

/** Why `character` cannot be read, and what to write instead when it looks like an operator. */
function unreadable(character: string): string {
  const instead = NOT_OPERATORS[character];
  if (instead === undefined) return `has a character it cannot read: ${JSON.stringify(character)}`;
  return `has "${character}", which is not an operator (${instead}); the operators are ${OPERATOR_LIST}`;
}

function unitValue(value: number, unit: Unit | null): number {
  if (unit === 's') return value * 1000;
  if (unit === '%') return value / 100;
  return value;
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let at = 0;
  while (true) {
    const start = at;
    while (at < source.length && /\s/.test(source[at]!)) at++;
    const spaceBefore = at > start || tokens.length === 0;
    if (at >= source.length) {
      tokens.push({ type: 'end', value: '', spaceBefore, spaceAfter: true });
      break;
    }
    if (tokens.length >= STYLE_PACK_LIMITS.expressionTokens) {
      throw new ExpressionError(`has more than ${STYLE_PACK_LIMITS.expressionTokens} tokens`);
    }
    const rest = source.slice(at);
    let token: Token;
    let length: number;
    const number = NUMBER.exec(rest);
    const colour = rest[0] === '#' ? COLOUR.exec(rest) : null;
    const cssVar = CSS_VAR.exec(rest);
    const name = NAME.exec(rest);
    if (number !== null) {
      const unitMatch = UNIT.exec(rest.slice(number[0].length));
      const unit = (unitMatch?.[0] ?? null) as Unit | null;
      if (!Number.isFinite(Number(number[0])))
        throw new ExpressionError('has a number that is too large');
      length = number[0].length + (unitMatch?.[0].length ?? 0);
      token = {
        type: 'num',
        value: unitValue(Number(number[0]), unit),
        unit,
        spaceBefore,
        spaceAfter: false,
      };
    } else if (rest[0] === "'") {
      const close = rest.indexOf("'", 1);
      if (close === -1) throw new ExpressionError('has a text that is not closed');
      const value = rest.slice(1, close);
      if (value.includes('\\')) throw new ExpressionError('has a text with a backslash');
      length = close + 1;
      token = { type: 'str', value, spaceBefore, spaceAfter: false };
    } else if (rest[0] === '#') {
      if (colour === null)
        throw new ExpressionError('has a colour that is not #rgb, #rrggbb or #rrggbbaa');
      length = colour[0].length;
      token = { type: 'colour', value: colour[0].toLowerCase(), spaceBefore, spaceAfter: false };
    } else if (cssVar !== null) {
      length = cssVar[0].length;
      token = { type: 'cssvar', value: cssVar[0].slice(2), spaceBefore, spaceAfter: false };
    } else if (name !== null) {
      length = name[0].length;
      const type = WORD_OPERATORS.has(name[0]) ? 'op' : 'name';
      token = { type, value: name[0], spaceBefore, spaceAfter: false };
    } else {
      const op = OPERATORS.find((candidate) => rest.startsWith(candidate));
      if (op === undefined) {
        throw new ExpressionError(unreadable(rest[0]!));
      }
      length = op.length;
      token = { type: 'op', value: op, spaceBefore, spaceAfter: false };
    }
    at += length;
    token.spaceAfter = at >= source.length || /\s/.test(source[at]!);
    tokens.push(token);
  }
  return tokens;
}

class Parser {
  readonly #tokens: Token[];
  #at = 0;
  #depth = 0;

  constructor(tokens: Token[]) {
    this.#tokens = tokens;
  }

  get #peek(): Token {
    return this.#tokens[this.#at]!;
  }

  #next(): Token {
    const token = this.#tokens[this.#at]!;
    if (token.type !== 'end') this.#at++;
    return token;
  }

  #isOp(value: string): boolean {
    const token = this.#peek;
    return token.type === 'op' && token.value === value;
  }

  #expectOp(value: string): void {
    if (!this.#isOp(value)) throw new ExpressionError(`expects "${value}" here`);
    this.#next();
  }

  parseAll(): Expr {
    const expr = this.#ternary();
    if (this.#peek.type !== 'end') {
      const before = this.#tokens[this.#at - 1];
      // `10% 3` is a share of 10 followed by a 3: most likely a remainder.
      const share = before?.type === 'num' && before.unit === '%' ? ` (${REMAINDER})` : '';
      throw new ExpressionError(`has something unexpected: "${this.#peek.value}"${share}`);
    }
    return expr;
  }

  #nested<T>(parse: () => T): T {
    if (++this.#depth > STYLE_PACK_LIMITS.expressionDepth) {
      throw new ExpressionError(`is nested deeper than ${STYLE_PACK_LIMITS.expressionDepth}`);
    }
    try {
      return parse();
    } finally {
      this.#depth--;
    }
  }

  #ternary(): Expr {
    return this.#nested(() => {
      const test = this.#binary(0);
      if (!this.#isOp('?')) return test;
      this.#next();
      const then = this.#ternary();
      this.#expectOp(':');
      const otherwise = this.#ternary();
      return { kind: 'cond', test, then, otherwise };
    });
  }

  /** The binary operators by level, loosest first. */
  static readonly LEVELS: readonly (readonly BinaryOp[])[] = [
    ['??'],
    ['or'],
    ['and'],
    ['==', '!='],
    ['<', '<=', '>', '>='],
    ['+', '-'],
    ['*', '/'],
  ];

  #binary(level: number): Expr {
    if (level >= Parser.LEVELS.length) return this.#unary();
    let left = this.#binary(level + 1);
    while (true) {
      const token = this.#peek;
      const op = Parser.LEVELS[level]!.find(
        (candidate) => token.type === 'op' && token.value === candidate,
      );
      if (op === undefined) return left;
      if (op === '-' && !(token.spaceBefore && token.spaceAfter)) {
        throw new ExpressionError('needs a space on each side of a minus between two values');
      }
      this.#next();
      const right = this.#binary(level + 1);
      left = { kind: 'binary', op, left, right };
    }
  }

  #unary(): Expr {
    if (this.#isOp('not')) {
      this.#next();
      return { kind: 'unary', op: 'not', arg: this.#unary() };
    }
    if (this.#isOp('-')) {
      this.#next();
      return { kind: 'unary', op: '-', arg: this.#unary() };
    }
    return this.#primary();
  }

  #primary(): Expr {
    const token = this.#next();
    switch (token.type) {
      case 'num':
        return { kind: 'num', value: token.value, unit: token.unit };
      case 'str':
        return { kind: 'str', value: token.value };
      case 'colour':
        return { kind: 'colour', value: token.value };
      case 'cssvar':
        throw new ExpressionError('uses --name outside var(--name)');
      case 'name':
        return this.#name(token.value);
      case 'op':
        if (token.value === '(') {
          const inner = this.#ternary();
          this.#expectOp(')');
          return inner;
        }
        throw new ExpressionError(`has something unexpected: "${token.value}"`);
      case 'end':
        throw new ExpressionError('ends too early');
    }
  }

  #name(name: string): Expr {
    if (this.#isOp('(')) {
      this.#next();
      if (name === 'var') {
        const reference = this.#next();
        if (reference.type !== 'cssvar') throw new ExpressionError('needs var(--name)');
        this.#expectOp(')');
        return { kind: 'var', name: reference.value };
      }
      const args: Expr[] = [];
      if (!this.#isOp(')')) {
        do {
          if (this.#isOp(',')) this.#next();
          const arg = this.#ternary();
          // A gradient's colour stop may carry a position: `#ffffff00 80%`.
          if (
            (name === 'linear-gradient' || name === 'radial-gradient') &&
            this.#peek.type === 'num'
          ) {
            args.push({ kind: 'call', name: STOP_FUNCTION, args: [arg, this.#primary()] });
          } else {
            args.push(arg);
          }
        } while (this.#isOp(','));
      }
      this.#expectOp(')');
      return { kind: 'call', name, args };
    }
    if (name === 'true') return { kind: 'bool', value: true };
    if (name === 'false') return { kind: 'bool', value: false };
    if (name === 'null') return { kind: 'null' };
    return { kind: 'name', name };
  }
}

/**
 * The tree of `source`. Throws {@link ExpressionError} when it is longer than
 * `expressionChars`, has more than `expressionTokens` tokens, is nested deeper than
 * `expressionDepth`, or is not an expression of the language.
 */
export function parseExpression(source: string): Expr {
  if (source.length > STYLE_PACK_LIMITS.expressionChars) {
    throw new ExpressionError(`is longer than ${STYLE_PACK_LIMITS.expressionChars} characters`);
  }
  if (source.trim() === '') throw new ExpressionError('is empty');
  return new Parser(tokenize(source)).parseAll();
}

/** A text template: literal text and `{expression}` parts, in order. */
export type TemplatePart = { literal: string } | { expr: Expr };

/**
 * The parts of a text `template` such as `"UR {fixed(hitError.unstableRate ?? 0, 2)}"`; `{{` and `}}`
 * write a brace. Throws {@link ExpressionError} for an unclosed brace or a part that is not an
 * expression.
 */
export function parseTemplate(template: string): TemplatePart[] {
  const parts: TemplatePart[] = [];
  let literal = '';
  let at = 0;
  let expressions = 0;
  while (at < template.length) {
    const char = template[at]!;
    if (char === '{' && template[at + 1] === '{') {
      literal += '{';
      at += 2;
    } else if (char === '}' && template[at + 1] === '}') {
      literal += '}';
      at += 2;
    } else if (char === '{') {
      const close = closingBrace(template, at + 1);
      if (close === -1) throw new ExpressionError('has a { that is not closed');
      if (++expressions > MAX_TEMPLATE_EXPRESSIONS) {
        throw new ExpressionError(`has more than ${MAX_TEMPLATE_EXPRESSIONS} {…} parts`);
      }
      if (literal !== '') parts.push({ literal });
      literal = '';
      parts.push({ expr: parseExpression(template.slice(at + 1, close)) });
      at = close + 1;
    } else if (char === '}') {
      throw new ExpressionError('has a } without a {');
    } else {
      literal += char;
      at++;
    }
  }
  if (literal !== '') parts.push({ literal });
  return parts;
}

/** Most expressions one text template may embed. */
const MAX_TEMPLATE_EXPRESSIONS = 16;

/** The index of the `}` that ends the expression starting at `from`, skipping quoted texts; -1 when none. */
function closingBrace(template: string, from: number): number {
  let quoted = false;
  for (let at = from; at < template.length; at++) {
    const char = template[at];
    if (char === "'") quoted = !quoted;
    else if (char === '}' && !quoted) return at;
  }
  return -1;
}
