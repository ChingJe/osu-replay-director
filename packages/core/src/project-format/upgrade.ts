/**
 * Upgrading what an earlier version stored. The studio's project file, the layout preset and the
 * export job each carry a format version; version 2 is the first in which every clip keeps all of
 * its own settings. A file of version 1 (what 0.1.0 to 0.2.2 wrote) is read, upgraded once to
 * version 2 here and written back, so that the video it draws is the same and nothing is filled in
 * at draw time afterwards:
 *
 * 1. the options the application's own styles gained since 0.1.0 are written into every clip, the
 *    looks of new cards and the thumbnail (`added-options.ts`);
 * 2. a YouTube title or description that is word for word a default of an earlier version becomes
 *    today's default;
 * 3. the board each clip ranks the play among is written into it (`board-data-upgrade.ts`).
 *
 * The upgrade works on the JSON as it was read, and only goes into what it knows: a part that is
 * not shaped as expected is left as it is, for the checks that follow to report, so the upgrade
 * adds no new way to fail.
 */

import { isPlainObject } from '../field-checks.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { upgradedYoutubeTemplates } from '../thumbnail/youtube-text.ts';
import { addedOptionsStep } from './added-options.ts';
import { boardDataStep, firstBoardQuery, onLeaderboardClips } from './board-data-upgrade.ts';
import { stepScenes, stepThumbnail, stepTracks } from './stored-owners.ts';

/** The format version of a stored project (and of a layout preset and an export job). */
export const STORED_FORMAT_VERSION = 2;

/** What upgrading a project needs that only its reader knows. */
export interface UpgradeContext {
  /** The styles the clips are drawn in now: the application's own and the installed packs'. */
  readonly styles: StyleRegistry;
}

/** The YouTube templates `value` is, upgraded; anything that is not a pair of texts as it is. */
export function upgradedStoredYoutube(value: unknown): unknown {
  if (!isPlainObject(value) || typeof value.title !== 'string') return value;
  if (typeof value.description !== 'string') return value;
  const upgraded = upgradedYoutubeTemplates({ title: value.title, description: value.description });
  return upgraded.title === value.title && upgraded.description === value.description
    ? value
    : { ...value, ...upgraded };
}

/**
 * The project `stored` (the `project` of a project file) written by the file format `version`,
 * as the current version stores it: the very value when it is current already, else an upgraded
 * copy (the value that was read is not changed).
 */
export function upgradeStoredProject(
  stored: unknown,
  version: number,
  context: UpgradeContext,
): unknown {
  if (version >= STORED_FORMAT_VERSION || !isPlainObject(stored)) return stored;
  const { styles } = context;
  const complete = addedOptionsStep(styles);
  const timeline = isPlainObject(stored.timeline) ? stored.timeline : null;
  // The options are completed first: what the first leaderboard asked for is read from them.
  const video = timeline === null ? undefined : stepTracks(timeline.video, complete);
  const query = firstBoardQuery(styles, onLeaderboardClips(video));
  const write = boardDataStep(styles, query);
  const both = (look: Parameters<typeof complete>[0]) => write({ ...look, options: complete(look) });
  const project: Record<string, unknown> = { ...stored };
  if (timeline !== null) {
    project.timeline = { ...timeline, video: stepTracks(video, write) };
  }
  if ('scenes' in stored) project.scenes = stepScenes(stored.scenes, both);
  if ('thumbnail' in stored) project.thumbnail = stepThumbnail(stored.thumbnail, both);
  if ('youtube' in stored) project.youtube = upgradedStoredYoutube(stored.youtube);
  return project;
}
