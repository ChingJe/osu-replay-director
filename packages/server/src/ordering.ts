/**
 * Orders strings by their UTF-16 code units, the same on every machine and
 * in every locale (unlike `localeCompare`): for folder and file names, where
 * the order only has to be stable, not friendly.
 */
export function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
