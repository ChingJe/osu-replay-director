export type SideName = 'left' | 'right';

const SIDED = /^(left|right)\.(.+)$/;

/** The side of a comparison `name` is of (`left.pp`) and the value it is there; null without one. */
export function sidedName(name: string): { side: SideName; name: string } | null {
  const found = SIDED.exec(name);
  return found === null ? null : { side: found[1] as SideName, name: found[2]! };
}

/** The track of the score out of a million, which a comparison's `left.score` glides along. */
export const STANDARDISED_SCORE_TRACK = 'score.standardised';

/** The track of its play a sided value glides along; `score` alone is the client's own score. */
export const sidedTrack = (name: string): string =>
  name === 'score' ? STANDARDISED_SCORE_TRACK : name;
