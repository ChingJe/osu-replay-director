export type SideName = 'left' | 'right';

const SIDED = /^(left|right)\.(.+)$/;

/** The side of a comparison `name` is of (`left.pp`) and the value it is there; null without one. */
export function sidedName(name: string): { side: SideName; name: string } | null {
  const found = SIDED.exec(name);
  return found === null ? null : { side: found[1] as SideName, name: found[2]! };
}
