/**
 * The tests of whether a card's data is there, as the pack writes them: a short one stays
 * itself, a long one becomes a variable of the pack so that an expression that holds several
 * stays short (and the same test used in several places is one variable).
 */

import { STYLE_PACK_LIMITS } from '../../../styles/style-pack-limits.ts';

/** A test this long or shorter is written where it is used. */
const INLINE_CHARS = 40;

/** Where the parts of a card put their tests. */
export type TestStore = Pick<Tests, 'named' | 'use'>;

/** The variables of the tests of one pack. */
export class Tests {
  /** The variables, by name. */
  readonly vars: Record<string, string> = {};
  readonly #names = new Map<string, string>();

  /** A variable of the pack under `name` that holds `expression`: the expression to write where it is used. */
  named(name: string, expression: string): string {
    this.vars[name] = expression;
    return `var(--${name})`;
  }

  /** The expression to write where `expression` (a test) is used. */
  use(expression: string): string {
    if (expression.length <= INLINE_CHARS) return expression;
    let name = this.#names.get(expression);
    if (name === undefined) {
      name = `t${this.#names.size}`;
      if (expression.length > STYLE_PACK_LIMITS.expressionChars) {
        throw new RangeError(`The test ${expression.slice(0, 60)}… is too long for an expression`);
      }
      this.#names.set(expression, name);
      this.vars[name] = expression;
    }
    return `var(--${name})`;
  }
}
