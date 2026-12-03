/**
 * The mods picked for the next leaderboard combination, kept across the inspector being drawn
 * again. The studio draws the panel again for things that are not an edit of the clip being
 * edited (a preview view that finished drawing, scores that arrived, a file whose name became
 * known); a pick made just before such a redraw must not go with it. Like the Rows list's cache,
 * it belongs to one inspector.
 */

export class ModsDraft {
  #last: { readonly what: string; readonly picks: Set<string> } | null = null;

  /**
   * The set of mods picked so far for `clips` (the ids of the clips the builder is drawn for)
   * whose data options are `values`. While both are the same as when it was last asked for, it is
   * the same set; when the user selects other clips, or edits a data option of them (Add, the
   * order, the size, the mods mode, a removed combination, an undo), it is a new, empty one.
   */
  picksFor(clips: readonly string[], values: unknown): Set<string> {
    const what = JSON.stringify([clips, values]);
    if (this.#last !== null && this.#last.what === what) return this.#last.picks;
    const picks = new Set<string>();
    this.#last = { what, picks };
    return picks;
  }

  /**
   * Forgets the picks: the user selected something else, or the builder is not drawn (the mods
   * mode is not custom), so that the same clips drawn later do not get old picks back.
   */
  clear(): void {
    this.#last = null;
  }
}
