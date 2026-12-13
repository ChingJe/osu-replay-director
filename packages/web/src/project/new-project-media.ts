/**
 * What a new project's media are placed with, read from the project itself, and the beatmap's
 * storyboard put in a project that is new. The studio and an export job without a saved project
 * (the command line's) both start a project with these, so both start from the same project.
 */

import {
  applyEdit,
  DEFAULT_BACKGROUNDS,
  newCardLooksOf,
  playfieldClipsOf,
  timelineRulesOf,
} from '@ord/core/edit';
import type { EditContext, EditTimeline, ProjectMediaParams, TimelineRules } from '@ord/core/edit';
import type { PlayData } from '../playback/load.ts';
import type { Prefs } from '../prefs/prefs.ts';
import type { StudioProject } from './project.ts';

/**
 * What placing media takes from a project and the settings (see the studio's
 * `projectMediaParams`), with the rules a card or failure effect the project lacks is read back
 * with.
 */
export function projectMediaParamsOf(
  project: Pick<StudioProject, 'timeline' | 'scenes'>,
  rulesBase: Readonly<TimelineRules>,
  failed: boolean,
  prefs: Prefs,
): ProjectMediaParams {
  const { timeline } = project;
  return {
    rules: timelineRulesOf(timeline, rulesBase, failed),
    cards: newCardLooksOf(timeline, project.scenes),
    gameplayBackground: {
      ...DEFAULT_BACKGROUNDS.gameplay,
      dim: prefs.playback.backgroundDim / 100,
    },
  };
}

/** What `timelineWithStoryboard` reads: the new project, the beatmap's storyboard and the settings. */
export interface StoryboardStart {
  readonly project: Pick<StudioProject, 'timeline' | 'scenes'>;
  readonly data: Pick<PlayData, 'storyboard'>;
  readonly prefs: Prefs;
  /** The time line rules a card or failure effect the project lacks is read back with (the studio's `rulesBaseOf`). */
  readonly rulesBase: Readonly<TimelineRules>;
  readonly context: EditContext;
}

/**
 * The new project's time line with the storyboard clip put in, and the edit's name; null when the
 * setting is off, the beatmap has no storyboard or the clip does not fit.
 */
export function timelineWithStoryboard(
  start: StoryboardStart,
): { timeline: EditTimeline; label: string } | null {
  const { project, data, prefs, context } = start;
  if (!prefs.playback.beatmapStoryboard || data.storyboard === null) return null;
  const at = playfieldClipsOf(project.timeline)[0]?.start ?? 0;
  const placed = applyEdit(
    project.timeline,
    {
      op: 'placeMedia',
      item: { kind: 'project', item: 'storyboard' },
      at,
      track: null,
      params: projectMediaParamsOf(
        project,
        start.rulesBase,
        context.facts.play.failTime !== null,
        prefs,
      ),
    },
    context,
  );
  return placed.ok ? { timeline: placed.timeline, label: placed.label } : null;
}
