/**
 * Decides which reports of the sound the preview's clock may believe after the sound was moved.
 * A move is asked for at once, but the mixing that answers it is made a while later (a long video's
 * sound has to be read first) and its sound reaches the output later still; until then the stream
 * still plays, or has just been cleared and a report of it is on its way. Such a report says where
 * the playhead was, not where it was put, so it must not move the clock. Every mixing carries a
 * number (`FeedStart.gen`); a report counts only when it is of the mixing that answers the move,
 * or a later one, however long that takes.
 */

/** No mixing answers the move yet: no report counts. */
const UNANSWERED = Number.POSITIVE_INFINITY;

export class SeekGate {
  /** The mixing a report must be of (or later) to count; null when nothing is waited for. */
  private needed: number | null = null;

  /** The sound was moved or cleared: the reports of what it held before no longer count. */
  moved(): void {
    this.needed = UNANSWERED;
  }

  /**
   * A mixing begins at `gen`. One that moves the sound answers the move; so does any one while
   * the move is unanswered (a mixing for an edit that came in between replaces the one that was
   * asked for, and is from the same place). That the later mixing is of the same place relies on
   * every mixing that moves the sound (a seek) bumping the generation synchronously, before any
   * other mixing can begin: a splice that began in between would otherwise be taken for the answer.
   */
  began(gen: number, moves: boolean): void {
    if (moves || this.needed === UNANSWERED) this.needed = gen;
  }

  /** Whether a report of the sound of mixing `gen` (null: of none yet) may be believed; it ends the wait when it is. */
  accepts(gen: number | null): boolean {
    if (this.needed === null) return true;
    if (gen === null || gen < this.needed) return false;
    this.needed = null;
    return true;
  }
}
