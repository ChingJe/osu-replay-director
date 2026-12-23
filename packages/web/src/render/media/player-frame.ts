/** What the player shows of a video whose frames are still being decoded, as functions of where its clock is. */

/** Whether a clock now at frame `to` went on there from `from`: not back, and at most `range` frames on (else it was moved, or looped). */
export function goesOn(from: number, to: number, range: number): boolean {
  return to >= from && to - from <= range;
}

/** What is on show since the clock was last moved. */
interface Showing {
  /** The frame shown; null before any. */
  readonly shown: number | null;
  /** Whether `shown` is of where the clock was before it was moved. */
  readonly held: boolean;
  /** The frame the clock was moved to: none before it is shown. */
  readonly floor: number;
  /** How many frames the decoder had handed over then: only later ones are shown. */
  readonly since: number;
}

/**
 * The frame to show with the clock at frame `index`, which is not decoded: the one of `kept` the
 * decoder handed over last among those the clock has reached, null to stay on the frame shown.
 * `kept` pairs each decoded frame with its place in the order they were handed over.
 */
export function decodedToShow(
  { shown, held, floor, since }: Showing,
  index: number,
  kept: Iterable<readonly [frame: number, handed: number]>,
): number | null {
  // Not the highest: a frame kept from an earlier visit, past where the decoder is now, would
  // stand in for every frame the decoder reaches after it.
  let found: number | null = null;
  let latest = since;
  for (const [frame, handed] of kept) {
    if (frame < floor || frame > index || handed <= latest) continue;
    found = frame;
    latest = handed;
  }
  // While the clock goes on the picture never goes back.
  if (found !== null && !held && shown !== null && shown <= index && found <= shown) return null;
  return found;
}
