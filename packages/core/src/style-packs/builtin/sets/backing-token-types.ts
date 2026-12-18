/** How a module of a set is backed: a plate, a rule, a plate of paper, corner brackets or a plate with cut corners. */

import type { PaperInk } from './paper-token-types.ts';

/** What stands under a module of the bottom row (a counter, the hit error panel). */
export type Backing = BackingPlate | BackingRule | BackingPaper | BackingBracket | BackingCut;

/**
 * A plate in the surface colour that leans with the set's slant, with a rule in the accent along
 * its top edge, `rule` px thick. `noun` names it in the packs' descriptions.
 */
export interface BackingPlate {
  readonly kind: 'plate';
  readonly noun: string;
  readonly rule: number;
}

/** No plate: a thin rule of `thickness` px in `colour` along the module's top edge, and nothing else. */
export interface BackingRule {
  readonly kind: 'rule';
  readonly noun: string;
  readonly thickness: number;
  readonly colour: string;
}

/** A plate of paper with the second ink `off` px beside it (`paper.ts`); the plate leaves that much of the module's box. */
export interface BackingPaper extends PaperInk {
  readonly kind: 'paper';
  readonly noun: string;
  readonly off: number;
}

/** No plate: corner brackets round the module's box, `arm` px long and `stroke` px thick, in `colour`. */
export interface BackingBracket {
  readonly kind: 'bracket';
  readonly noun: string;
  readonly arm: number;
  readonly stroke: number;
  readonly colour: string;
}

/**
 * A plate with its two corners on the outer side of the module cut by `cut` px (the top left and
 * bottom left on the left of the centre, the right ones on the right), with the look's thin
 * outline, and the accent in the top left cut of the plate on the left.
 */
export interface BackingCut {
  readonly kind: 'cut';
  readonly noun: string;
  readonly cut: number;
}
