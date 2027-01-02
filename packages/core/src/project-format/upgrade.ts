/**
 * Upgrading what an earlier version stored. The studio's project file, the layout preset and the
 * export job each carry a format version; version 2 is the first in which every clip keeps all of
 * its own settings. A file of version 1 (what 0.1.0 to 0.2.2 wrote) is read, upgraded once to
 * version 2 here and written back, so that the video it draws is the same and nothing is filled in
 * at draw time afterwards:
 *
 * 1. the options the application's own styles gained since 0.1.0 are written into every clip, the
 *    looks of new cards and the thumbnail (`stored-looks/added-options.ts`);
 * 2. a YouTube title or description that is word for word a default of an earlier version becomes
 *    today's default;
 * 3. the board each clip ranks the play among is written into it (`board-data-upgrade.ts`);
 * 4. the levels of the game sound that a sound track kept are written into its game sound clips
 *    (`sound-levels-step.ts`);
 * 5. the component theme of the video is written into every element and card clip, the
 *    looks of new cards and the thumbnail (`theme-step.ts`);
 * 6. the skin and the gameplay look of the video are written into every playfield clip, and the
 *    choice of the beatmap's hit sounds into every game sound clip (`skin-step.ts`); "Skip intro"
 *    stays with the project;
 * 7. the mods and the cursor Auto played with, which the settings gave, are written into the
 *    project of an Auto play (`auto-step.ts`); the project of a replay gets null;
 * 8. the thumbnail of one of the `LEGACY_THUMBNAIL_LOOKS` gets in its theme what the style drew with
 *    before it read the theme for its text and plate colours and fonts (`theme-step.ts`).
 *
 * The upgrade works on the JSON as it was read, and only goes into what it knows: a part that is
 * not shaped as expected is left as it is, for the checks that follow to report, so the upgrade
 * adds no new way to fail.
 */

import { isPlainObject } from '../field-checks.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import type { AutoPlay } from '../auto/auto-play.ts';
import { upgradedStoredYoutube } from './youtube-step.ts';
import { projectWithAuto } from './auto-step.ts';
import { addedOptionsStep, notingEarlierLooks } from '../stored-looks/added-options.ts';
import { withoutFailureStyle } from '../stored-looks/failure-style.ts';
import { boardDataStep, firstBoardQuery, onLeaderboardClips } from './board-data-upgrade.ts';
import { upgradedSoundTracks } from './sound-levels-step.ts';
import { stepScenes, stepThumbnail, stepTracks } from '../stored-looks/stored-owners.ts';
import { projectWithPlayfieldLooks } from './skin-step.ts';
import { projectWithThemes, projectWithThumbnailValues } from './theme-step.ts';

/** The format version of a stored project (and of a layout preset and an export job). */
export const STORED_FORMAT_VERSION = 2;

/** What upgrading a project needs that only its reader knows. */
export interface UpgradeContext {
  /** The styles the clips are drawn in now: the application's own and the installed packs'. */
  readonly styles: StyleRegistry;
  /** The accent of the export settings now: the classic theme of a project with no theme of its own is drawn in it. */
  readonly accent: string;
  /**
   * How Auto plays now, in the settings: what the project of an Auto play is given (it showed
   * the play with them until now); null when the project is a replay's.
   */
  readonly auto: AutoPlay | null;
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
  const { styles, accent, auto } = context;
  const { step: complete, noted } = notingEarlierLooks(addedOptionsStep(styles));
  const timeline = isPlainObject(stored.timeline) ? stored.timeline : null;
  // The options are completed first: what the first leaderboard asked for is read from them.
  const video = timeline === null ? undefined : stepTracks(timeline.video, complete);
  const query = firstBoardQuery(styles, onLeaderboardClips(video));
  const write = boardDataStep(styles, query);
  const both = (look: Parameters<typeof complete>[0]) =>
    write({ ...look, options: complete(look) });
  const project: Record<string, unknown> = { ...stored };
  if (timeline !== null) {
    project.timeline = {
      ...timeline,
      video: stepTracks(video, write),
      ...('audio' in timeline ? { audio: upgradedSoundTracks(timeline.audio) } : {}),
    };
  }
  if ('scenes' in stored) project.scenes = stepScenes(stored.scenes, both);
  if ('thumbnail' in stored) project.thumbnail = stepThumbnail(stored.thumbnail, both);
  if ('youtube' in stored) project.youtube = upgradedStoredYoutube(stored.youtube);
  const played = projectWithAuto(
    projectWithPlayfieldLooks(projectWithThemes(project, accent)),
    auto,
  );
  return noted(withoutFailureStyle(projectWithThumbnailValues(played)) as typeof project);
}
