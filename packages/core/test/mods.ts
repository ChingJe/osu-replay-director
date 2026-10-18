import type { AppliedMod } from '../src/rules/mods.ts';

/** The mods of the given acronyms, without settings. */
export function applied(...acronyms: string[]): AppliedMod[] {
  return acronyms.map((acronym) => ({ acronym }));
}

/** DT at the given speed. */
export function dt(speed: number): AppliedMod {
  return { acronym: 'DT', settings: { speed_change: speed } };
}
