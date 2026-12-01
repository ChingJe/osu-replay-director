/**
 * What an export job written by an earlier version lacks. A job carries every option of every
 * style it uses (so that a later version that changes a style's defaults does not change how a
 * queued job renders), and a job that is read must have exactly the options the style has now.
 * A style that gained an option since then must still read the jobs written before it: this table
 * says, for each such style, what the options it gained were for the job, the value that draws
 * what the job drew when it was made. A job that already has the option keeps its value.
 *
 * Add a style's new options here in the version that adds them, never change a line: a job from
 * any earlier version is completed with the values of the line.
 */

import { isPlainObject } from '../field-checks.ts';
import type { OptionValue } from '../styles/option-schema.ts';
import {
  OTHER_ROWS_KEY,
  OTHER_ROWS_LOOKS,
  OTHER_ROWS_LOOK_KEY,
  OTHER_ROWS_UNDIMMED,
} from '../widgets/leaderboard-other-rows.ts';

/**
 * The options the leaderboards gained when they began to follow the play (the four sets and the
 * Classic, Avatar + grade, Compact and Cards styles): the
 * jobs written before drew the first rows of the list, so that is what they keep drawing (a
 * following list would need the scores around the play, which the job holds fewer of). The board
 * size came with them: those jobs drew a board of the scores they carry, which is the 100.
 */
const FOLLOW_LEADERBOARD: Readonly<Record<string, OptionValue>> = {
  listMode: 'top',
  anchor: 'bottom',
  scrollTime: 300,
  boardSize: '100',
};

/**
 * The option the results cards gained with their credit line (the four looks): the jobs written
 * before it drew no line, so that is what they keep drawing.
 */
const RESULTS_CREDIT: Readonly<Record<string, OptionValue>> = { credit: false };

/**
 * The option the leaderboards of the four sets gained to dim the other players' rows
 * (`Other rows`): the jobs written before drew them as they were, so that is what they keep
 * drawing (100 per cent).
 */
const OTHER_ROWS: Readonly<Record<string, OptionValue>> = { [OTHER_ROWS_KEY]: OTHER_ROWS_UNDIMMED };

/**
 * The Arc leaderboard also gained the way its other rows dim: the jobs written before drew only
 * the name and the pp of those rows at 0.82.
 */
const ARC_OTHER_ROWS: Readonly<Record<string, OptionValue>> = {
  ...OTHER_ROWS,
  [OTHER_ROWS_LOOK_KEY]: OTHER_ROWS_LOOKS.earlier,
};

/** The options each style gained, by style id, with the value a job that does not have them has. */
export const LEGACY_OPTIONS: Readonly<Record<string, Readonly<Record<string, OptionValue>>>> =
  Object.freeze({
    'builtin:leaderboard.arc': { ...FOLLOW_LEADERBOARD, ...ARC_OTHER_ROWS },
    'builtin:leaderboard.block': { ...FOLLOW_LEADERBOARD, ...OTHER_ROWS },
    'builtin:leaderboard.hairline': { ...FOLLOW_LEADERBOARD, ...OTHER_ROWS },
    'builtin:leaderboard.arcade': { ...FOLLOW_LEADERBOARD, ...OTHER_ROWS },
    'builtin:leaderboard.classic': FOLLOW_LEADERBOARD,
    'builtin:leaderboard.avatar': FOLLOW_LEADERBOARD,
    'builtin:leaderboard.compact': FOLLOW_LEADERBOARD,
    'builtin:leaderboard.card': FOLLOW_LEADERBOARD,
    'builtin:results.arc': RESULTS_CREDIT,
    'builtin:results.block': RESULTS_CREDIT,
    'builtin:results.hairline': RESULTS_CREDIT,
    'builtin:results.arcade': RESULTS_CREDIT,
  });

/** `clip` (an element or a card) with the options its style gained since the job was written (the clip itself when it lacks none). */
function completeClip(clip: unknown): unknown {
  if (
    !isPlainObject(clip) ||
    (clip.kind !== 'element' && clip.kind !== 'scene') ||
    typeof clip.styleId !== 'string'
  ) {
    return clip;
  }
  const legacy = Object.hasOwn(LEGACY_OPTIONS, clip.styleId)
    ? LEGACY_OPTIONS[clip.styleId]
    : undefined;
  if (legacy === undefined || !isPlainObject(clip.options)) return clip;
  const options = clip.options;
  const missing = Object.entries(legacy).filter(([key]) => !Object.hasOwn(options, key));
  if (missing.length === 0) return clip;
  return { ...clip, options: { ...options, ...Object.fromEntries(missing) } };
}

/**
 * `job` (as read from outside, not yet checked) with the options its styles gained since it was
 * written filled in on the clips of its time line; the same value when there is nothing to fill.
 * Anything that is not the shape of a job is let through: the check that follows says what is
 * wrong with it.
 */
export function completeLegacyOptions(job: unknown): unknown {
  if (!isPlainObject(job) || !isPlainObject(job.timeline) || !Array.isArray(job.timeline.video)) {
    return job;
  }
  const { timeline } = job;
  let changed = false;
  const video = (timeline.video as unknown[]).map((track) => {
    if (!isPlainObject(track) || !Array.isArray(track.clips)) return track;
    const before = track.clips as unknown[];
    const clips = before.map(completeClip);
    if (clips.every((clip, index) => clip === before[index])) return track;
    changed = true;
    return { ...track, clips };
  });
  return changed ? { ...job, timeline: { ...timeline, video } } : job;
}
