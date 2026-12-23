/** What the player shows and decodes next of a video whose decoder is behind its clock, as functions of where the two are. */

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

/** The fewest frames of a step: more than come out of the decoder with the frame asked for. */
export const MIN_STEP = 6;
const MAX_STEP = 60;
/** How long a step should take, ms: the time a picture stands while the decoder catches up. */
export const STEP_MS = 150;

/** The frames of the next step after one of `frames` that took `tookMs`. */
export function stepAfter(frames: number, tookMs: number): number {
  const fitting = Math.round((frames * STEP_MS) / Math.max(1, tookMs));
  return Math.min(MAX_STEP, 2 * frames, Math.max(MIN_STEP, fitting));
}

/** What a decode of the player reached: the frame asked for, a frame on the way to it, or one the clock has yet to come to. */
export type Reached = 'asked' | 'step' | 'ahead';

/**
 * The frame to decode for a clock at frame `target` with the decoder at `head`, and what that
 * is; null when the clock has yet to come to `head`. A decoder more than a few frames behind goes
 * on `step` frames at a time, each step's last frame shown, or to where the clock will be (`lead`
 * frames on) once that is within a step: asked for the clock's frame, it would find the clock
 * gone on. `last` is the video's last frame.
 */
export function nextDecode(
  at: { readonly head: number; readonly reached: Reached; readonly step: number },
  target: number,
  lead: number,
  last: number,
): { index: number; reached: Reached } | null {
  const { head, reached, step } = at;
  if (target < head && reached === 'ahead') return null;
  // The frames that came out after a step's last are closed: one of them would be decoded again
  // from its key frame, so a step is never followed by the frame asked for.
  const near = target - head <= MIN_STEP && reached !== 'step';
  if (target <= head || near) return { index: target, reached: 'asked' };
  if (target > head + step) return { index: head + step, reached: 'step' };
  const meeting = Math.max(head + MIN_STEP, target + lead);
  return { index: Math.min(last, head + step, meeting), reached: 'ahead' };
}
