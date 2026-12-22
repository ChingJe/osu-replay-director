/**
 * How adding the beatmap's video to a project came out, and what to tell the user of it. The
 * studio (a new project, Media > Project) and an export job without a saved project both say it in
 * the same words.
 */

/** How putting the video on the time line came out. */
export type Placed =
  | { readonly status: 'placed' }
  /** A clip of this file is on the beatmap video track already. */
  | { readonly status: 'already' }
  | { readonly status: 'gone' }
  | { readonly status: 'other' }
  | { readonly status: 'failed'; readonly problem: string };

/** How adding the beatmap's video came out, from looking for the file on. */
export type Added =
  | Placed
  /** The beatmap has no video. */
  | { readonly status: 'none' }
  /** It names a file its set does not hold. */
  | { readonly status: 'missing'; readonly filename: string }
  /** The file could not be brought into the library. */
  | { readonly status: 'unusable'; readonly problem: string };

const withStop = (sentence: string): string => (sentence.endsWith('.') ? sentence : `${sentence}.`);

/**
 * What to tell the user about how adding came out, as a sentence; null when there is nothing to
 * say (it was added, there is no video, or the screen went). The new project's placing and the
 * Project row say the same, one as a warning and the other as an error.
 */
export function describeAdded(added: Added): string | null {
  switch (added.status) {
    case 'missing':
      return `The beatmap’s video (${added.filename}) is missing, so it has no video clip.`;
    case 'unusable':
      return withStop(`The beatmap’s video could not be used: ${added.problem}`);
    case 'failed':
      return withStop(`The beatmap’s video was not put on the timeline: ${added.problem}`);
    case 'already':
      return 'The beatmap’s video is already on the timeline.';
    case 'other':
      return 'The beatmap’s video was added to the library. It was not placed: another version was opened.';
    case 'placed':
    case 'none':
    case 'gone':
      return null;
  }
}
