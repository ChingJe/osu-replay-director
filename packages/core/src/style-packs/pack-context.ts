/**
 * What the pieces of the validator share while one pack is checked: the errors found (each with
 * its place in `style.json`), the pack's parameters, variables, images, fonts and keyframes, the
 * values and events its expressions read, and the compiled expressions.
 */

import type { StyledType } from '../styles/element-types.ts';
import type { StyleReads } from '../styles/registry.ts';
import { listSource } from './check-lists.ts';
import { typeOf } from './check-expression.ts';
import { newUsage } from './check-scope.ts';
import type { ExprScope, Usage } from './check-scope.ts';
import type { ExprType } from './catalogue.ts';
import { ExpressionError, parseExpression, parseTemplate } from './expression.ts';
import type { Expr, TemplatePart } from './expression.ts';
import { STYLE_PACK_LIMITS } from '../styles/style-pack-limits.ts';
import { FONT_SINCE } from './types.ts';

/** The list of the mods of the player's best scores, which each row reads a part of. */
const TOP_PLAY_MODS = 'online.topPlays.mods';

/** The list of the mods of the rows of a leaderboard, which each row reads a part of. */
const ROW_MODS = 'leaderboard.rowMods';
const FINAL_TAG = 'scene.finalTag';

/** One thing wrong in a pack: where in `style.json` (or which file), and what. */
export interface StylePackError {
  /** A JSON path such as `root[2].style.width`, or an archive path such as `images/frame.png`. */
  path: string;
  message: string;
}

export class PackContext {
  readonly errors: StylePackError[] = [];
  /** What a pack's version lets through that a later version refuses (see `refuseSince`). */
  readonly warnings: StylePackError[] = [];
  readonly usage: Usage = newUsage();
  /** Every expression of the pack, compiled, by the path of the property it is in. */
  readonly compiled = new Map<string, Expr | TemplatePart[]>();
  readonly params = new Map<string, ExprType>();
  /** The values each enum parameter offers, by key (a keyword property may read one). */
  readonly enumChoices = new Map<string, readonly string[]>();
  readonly varSources = new Map<string, string>();
  readonly assetIds = new Set<string>();
  readonly fontIds = new Set<string>();
  readonly keyframeNames = new Set<string>();
  /** The pack's images and fonts that something refers to. */
  readonly usedAssets = new Set<string>();
  readonly usedFonts = new Set<string>();
  /** The events that start each keyframe set (`on`), and whether a `while` uses it. */
  readonly keyframeTriggers = new Map<string, { events: Set<string>; usedByWhile: boolean }>();
  /** The path of a node that cannot be trimmed, by each keyframe set that node runs. */
  readonly untrimmedBy = new Map<string, string>();
  readonly #varTypes = new Map<string, ExprType | null>();
  /** The list value each variable that holds a list comes from (see `listSource`). */
  readonly #varLists = new Map<string, string | null>();
  readonly #resolving = new Set<string>();
  /** The variables already checked for what the places of a moving list may read, by `list|name`. */
  readonly #historyVars = new Set<string>();
  readonly elementType: StyledType;
  /** Whether the pack declares `follow`, which opens the `follow.…` values. */
  follow = false;
  /** Whether the pack is a card of two plays, which opens the `left.…` and `right.…` values. */
  twoPlays = false;
  /**
   * The format version the pack says it is written for; null when what it says is not a version
   * (which is reported where the version is checked).
   */
  readonly formatVersion: number | null;

  constructor(elementType: StyledType, formatVersion: number | null) {
    this.elementType = elementType;
    this.formatVersion = formatVersion;
  }

  report(path: string, message: string): void {
    this.errors.push({ path, message });
  }

  /**
   * A refusal that holds from format version `since` on. An installed pack is checked again at
   * every load, so a pack written for an earlier version, which was accepted then, must keep
   * loading and drawing as it did: for it the same finding is a warning (which `--style-check`
   * lists), with a note that raising `formatVersion` to `since` makes it an error.
   */
  refuseSince(path: string, message: string, since: number): void {
    if (this.formatVersion === null || this.formatVersion >= since) {
      this.report(path, message);
      return;
    }
    this.warnings.push({
      path,
      message: `${message}. This pack says formatVersion ${this.formatVersion}, so it is drawn as it always was and this is only a warning; at formatVersion ${since} it is an error`,
    });
  }

  /**
   * Whether the pack's format version has what is written at `path`, which version `since`
   * added. When it has not, that is reported at `path` and is all there is to say of it: the
   * caller checks nothing more of what the pack's version does not have. Being written is what
   * counts, whatever the value.
   */
  has(path: string, since: number): boolean {
    if (this.formatVersion === null || this.formatVersion >= since) return true;
    this.report(
      path,
      `needs formatVersion ${since} or later (this pack says ${this.formatVersion})`,
    );
    return false;
  }

  /** `has` for the shipped font `id`: true for the fonts that were in every version. */
  hasFont(path: string, id: string): boolean {
    const since = FONT_SINCE[id];
    return since === undefined || this.has(path, since);
  }

  /**
   * What the expressions checked so far read of the items of the pack's lists, in the form a
   * style keeps: the names sorted, under their lists sorted.
   */
  reads(): StyleReads {
    const lists = [...this.usage.items.keys()].sort();
    return {
      items: Object.fromEntries(
        lists.map((list) => [list, [...this.usage.items.get(list)!].sort()]),
      ),
      topPlayMods: this.usage.values.has(TOP_PLAY_MODS),
      rowMods: this.usage.values.has(ROW_MODS),
      ...(this.usage.values.has(FINAL_TAG) ? { finalTag: true as const } : {}),
    };
  }

  /** The base scope of expressions at the top level of the pack; `extra` narrows or widens it. */
  scope(extra: Partial<ExprScope> = {}): ExprScope {
    return {
      elementType: this.elementType,
      params: this.params,
      follow: this.follow,
      twoPlays: this.twoPlays,
      variable: (name) => this.variableType(name),
      variableList: (name) => {
        this.variableType(name);
        return this.#varLists.get(name) ?? null;
      },
      ...extra,
    };
  }

  /**
   * The scope of what the places of the moving list `list` depend on (a repeat's `each` and
   * `key`, and the variables they read): see `ExprScope.history`.
   */
  historyScope(list: string, extra: Partial<ExprScope> = {}): ExprScope {
    return this.scope({
      lists: true,
      history: { list, checkVariable: (name) => this.#checkHistoryVariable(name, list) },
      ...extra,
    });
  }

  #checkHistoryVariable(name: string, list: string): void {
    const key = `${list}|${name}`;
    if (this.#historyVars.has(key)) return;
    this.#historyVars.add(key);
    const source = this.varSources.get(name);
    if (source === undefined) return;
    try {
      typeOf(parseExpression(source), this.historyScope(list), newUsage());
    } catch (error) {
      if (!(error instanceof ExpressionError)) throw error;
      throw new ExpressionError(`reads "--${name}", whose expression ${error.message}`);
    }
  }

  /**
   * The type of the variable `name`: undefined when there is none, null when it is wrong (the
   * problem is reported once, at the variable, whoever reads it first).
   */
  variableType(name: string): ExprType | null | undefined {
    const source = this.varSources.get(name);
    if (source === undefined) return undefined;
    const known = this.#varTypes.get(name);
    if (known !== undefined) return known;
    if (this.#resolving.has(name)) {
      throw new ExpressionError(`"--${name}" is part of a loop of variables`);
    }
    this.#resolving.add(name);
    let type: ExprType | null = null;
    try {
      const scope = this.scope({ lists: true });
      const expr = this.#compile(`vars.${name}`, source);
      type = typeOf(expr, scope, this.usage);
      if (type === 'list') this.#varLists.set(name, listSource(expr, scope));
    } catch (error) {
      if (!(error instanceof ExpressionError)) throw error;
      this.report(`vars.${name}`, error.message);
    } finally {
      this.#resolving.delete(name);
    }
    this.#varTypes.set(name, type);
    return type;
  }

  /** Checks every variable once, in the order written. */
  checkVariables(): void {
    for (const name of this.varSources.keys()) this.variableType(name);
  }

  #compile(path: string, source: string): Expr {
    const expr = parseExpression(source);
    this.compiled.set(path, expr);
    return expr;
  }

  /**
   * Parses and type-checks the expression `source` at `path`; reports a problem (once) and gives
   * null when there is one. The type of a sound expression is returned for the caller to compare.
   */
  expression(path: string, source: string, scope: ExprScope = this.scope()): ExprType | null {
    try {
      return typeOf(this.#compile(path, source), scope, this.usage);
    } catch (error) {
      if (!(error instanceof ExpressionError)) throw error;
      this.report(path, error.message);
      return null;
    }
  }

  /**
   * Same for the `each` of a `repeat` or `polygon`: a list expression (a list may be built in
   * it). Gives the list value the items come from; null, with the problem reported, when the
   * expression is not a sound list.
   */
  listExpression(path: string, source: string, scope: ExprScope): string | null {
    try {
      const listScope: ExprScope = { ...scope, lists: true };
      const expr = this.#compile(path, source);
      const type = typeOf(expr, listScope, this.usage);
      if (type !== 'list') {
        this.report(path, `is ${type === 'null' ? 'no value' : type}, where a list is wanted`);
        return null;
      }
      return listSource(expr, listScope);
    } catch (error) {
      if (!(error instanceof ExpressionError)) throw error;
      this.report(path, error.message);
      return null;
    }
  }

  /**
   * Checks again, in the scope of what the places of a moving list depend on, the expression
   * `source` (the `each` or `key` of a repeat that moves its items); reports a problem once.
   */
  historyExpression(path: string, source: string, scope: ExprScope): ExprType | null {
    try {
      return typeOf(parseExpression(source), scope, newUsage());
    } catch (error) {
      if (!(error instanceof ExpressionError)) throw error;
      this.report(path, error.message);
      return null;
    }
  }

  /**
   * Same for a text template: every `{…}` part must be a text, number or no value, and the fixed
   * text at most `maxLiterals` characters.
   */
  template(
    path: string,
    source: string,
    scope: ExprScope = this.scope(),
    maxLiterals: number = STYLE_PACK_LIMITS.textChars,
  ): void {
    let parts: TemplatePart[];
    try {
      parts = parseTemplate(source);
    } catch (error) {
      if (!(error instanceof ExpressionError)) throw error;
      this.report(path, error.message);
      return;
    }
    this.compiled.set(path, parts);
    let literals = 0;
    for (const [index, part] of parts.entries()) {
      if ('literal' in part) {
        literals += part.literal.length;
        continue;
      }
      try {
        const type = typeOf(part.expr, scope, this.usage);
        if (type !== 'number' && type !== 'text' && type !== 'null') {
          this.report(path, `has a {…} part (#${index + 1}) that is ${type}, not text or a number`);
        }
      } catch (error) {
        if (!(error instanceof ExpressionError)) throw error;
        this.report(path, error.message);
      }
    }
    if (literals > maxLiterals) {
      this.report(path, `has more than ${maxLiterals} characters of fixed text`);
    }
  }
}
