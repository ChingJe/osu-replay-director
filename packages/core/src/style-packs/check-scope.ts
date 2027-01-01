/**
 * The shapes the type check of an expression shares between its files: what an expression is
 * checked against (`ExprScope`) and what the expressions of a pack are found to read (`Usage`).
 */

import type { StyledType } from '../styles/element-types.ts';
import { STYLE_NEEDS } from '../styles/registry.ts';
import type { StyleNeed } from '../styles/registry.ts';
import type { ExprType } from './catalogue.ts';

/** What an expression is checked against. */
export interface ExprScope {
  /** The kind of element (or scene) the pack is for. */
  elementType: StyledType;
  /** The type of each parameter, by key. */
  params: ReadonlyMap<string, ExprType>;
  /** The type of each variable, by name; the checker resolves them on demand. */
  variable(name: string): ExprType | null | undefined;
  /**
   * Inside a `repeat`: the fields of an item (`item.offset`); null when `index`/`count` only.
   * `slot` is for a `repeat` that moves its items (`slot` is readable in its item).
   */
  repeat?: {
    item: Readonly<Record<string, ExprType>> | null;
    slot?: boolean;
    /** The format version that added each field of the item a later version added. */
    since?: Readonly<Record<string, number>> | undefined;
    /**
     * The list value the items come from (see `listSource`): the names read in the item are noted
     * under it (`Usage.items`). Null where there is no list to note them under (a repeat that
     * counts, an `each` that is not sound) and where nothing is drawn (the `key` of a repeat).
     * Every scope of a repeat says which, so that none leaves the names out by forgetting it.
     */
    list: string | null;
  };
  /** In the `before` and `after` points of a polygon: its first and last point (`first.x`). */
  ends?: boolean;
  /** Inside keyframes: what the events that trigger them carry, by field. */
  event?: Readonly<Record<string, ExprType>>;
  /** Only parameters may be read (`enabledIf`). */
  paramsOnly?: boolean;
  /** Whether the pack declares `follow`, which opens the `follow.…` values. */
  follow?: boolean;
  /** Whether the pack is a card of two plays, which opens the `left.…` and `right.…` values. */
  twoPlays?: boolean;
  /**
   * The list value variable `name` holds (see `listSource`); null when it holds no list. Resolves
   * the variable on demand like `variable`.
   */
  variableList?(name: string): string | null;
  /** Whether an expression here may build a list (`slice`, `take`): variables and `each`. */
  lists?: boolean;
  /**
   * The places of a moving list are worked out from the list's record alone, so the `each` and
   * `key` of a `repeat` that moves its items (and the variables they read) may read only that
   * list value (`list`) and the parameters. Checks a variable the same way, once.
   */
  history?: { list: string; checkVariable(name: string): void };
}

/** What the expressions read, collected across a pack. */
export interface Usage {
  values: Set<string>;
  events: Set<string>;
  needs: Set<StyleNeed>;
  /** The format version each name read needs, for the names a later version added. */
  since: Map<string, number>;
  /**
   * The names read in the items of each list (`item.pp`), by the list value the items come from:
   * what a `repeat` or `polygon` over the list reads of each item.
   */
  items: Map<string, Set<string>>;
}

export function newUsage(): Usage {
  return {
    values: new Set(),
    events: new Set(),
    needs: new Set(),
    since: new Map(),
    items: new Map(),
  };
}

/** The needs in the order `STYLE_NEEDS` lists them. */
export function orderedNeeds(needs: ReadonlySet<StyleNeed>): StyleNeed[] {
  return STYLE_NEEDS.filter((need) => needs.has(need));
}
