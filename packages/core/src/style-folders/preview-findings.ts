/**
 * What the preview tells an author of the texts of a picture. The text box checker (the one the
 * look checks use) finds everything that could be wrong; most of it is how a style behaves on
 * purpose: a text that shrinks as far as its own fit allows is the style's fit at work, and a row that slides in
 * is outside its box on the way. What is left is a finding: texts that overlap, a text that
 * leaves its plate or the box of the style by a pixel or more. The rule depends on the kind of
 * text and of state, never on the name of a style, so a style an author writes is judged the
 * way the built-in ones are.
 */

import type { TextReport } from './frame-text-boxes.ts';

/** One thing to look at in a picture. */
export interface Finding {
  readonly rule: string;
  readonly text: string;
}

/** How far a text may reach out of its box or plate before it is a finding, px. */
const OUT_OF_PLACE_PX = 1;

/** The rules about where a text is in relation to what holds it. */
const POSITION_RULES: readonly string[] = ['outside-pack', 'clipped', 'outside-backing'];

/** The distance a violation names (`... by 5.0`), or null. */
function reach(detail: string): number | null {
  const found = /by (\d+(?:\.\d+)?)(?:\s|$)/.exec(detail);
  return found === null ? null : Number(found[1]);
}

/**
 * The `minShrink` each text of `manifest` writes, by the text's id: how far its own fit lets it
 * shrink. A text that is shrunk to that is as its fit says.
 */
export function shrinkFloors(manifest: unknown): Map<string, number> {
  const floors = new Map<string, number>();
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const entry of value) walk(entry);
    } else if (typeof value === 'object' && value !== null) {
      const node = value as Record<string, unknown>;
      if (typeof node.id === 'string' && typeof node.minShrink === 'number') {
        floors.set(node.id, node.minShrink);
      }
      for (const entry of Object.values(node)) walk(entry);
    }
  };
  walk(manifest);
  return floors;
}

/**
 * The findings of `report`. `moving` is a state that is in the middle of a movement (a leaderboard
 * row passing another, a card that is still coming in): where a text is, relative to what holds
 * it, is not judged then.
 */
export function previewFindings(
  report: TextReport,
  moving: boolean,
  floors: ReadonlyMap<string, number> = new Map(),
): Finding[] {
  const found: Finding[] = [];
  for (const violation of report.violations) {
    // A text shrunk to what its own fit allows (`minShrink`) is as the style says; one shrunk below
    // that, or by a fit that sets no limit, is squashed.
    if (violation.rule === 'squashed') {
      const shrunk = /shrunk to (\d+(?:\.\d+)?)/.exec(violation.detail);
      const floor = floors.get(violation.a);
      if (shrunk !== null && floor !== undefined && Number(shrunk[1]) >= floor - 0.005) continue;
    }
    if (POSITION_RULES.includes(violation.rule)) {
      if (moving) continue;
      const out = reach(violation.detail);
      if (out !== null && out < OUT_OF_PLACE_PX) continue;
    }
    found.push({
      rule: violation.rule,
      text:
        violation.b === null
          ? `${violation.a}: ${violation.detail}`
          : `${violation.a} and ${violation.b}: ${violation.detail}`,
    });
  }
  return found;
}
