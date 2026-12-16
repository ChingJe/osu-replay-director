/** How a module of a set is backed: a plate, a rule or a plate of paper. */

/** What stands under a module of the bottom row (a counter, the hit error panel). */
export type Backing = BackingPlate | BackingRule | BackingPaper;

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
export interface BackingPaper {
  readonly kind: 'paper';
  readonly noun: string;
  readonly off: number;
}
