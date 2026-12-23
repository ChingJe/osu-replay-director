/** What the pointer or the wheel began and has not yet kept: a drag, a press, a zoom in progress. */

export interface HalfDone {
  /** Another project was put in: ends without writing anything. */
  drop(): void;
  /** The screen it is on is taken down: a drag is taken back, a turn of the wheel is kept. */
  leave(): void;
}

const held = new Set<HalfDone>();

export function holdHalfDone(thing: HalfDone): () => void {
  held.add(thing);
  return () => void held.delete(thing);
}

export function isAnythingHalfDone(): boolean {
  return held.size > 0;
}

export function dropHalfDone(): void {
  for (const thing of [...held]) if (held.delete(thing)) thing.drop();
}

export function leaveHalfDone(): void {
  for (const thing of [...held]) if (held.delete(thing)) thing.leave();
}
