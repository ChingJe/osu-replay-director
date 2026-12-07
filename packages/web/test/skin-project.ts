/**
 * A project whose time line has, besides the gameplay clip, a clip of each kind that
 * has a skin of its own (a failure effect, game sound clips, skin elements), two leaderboards in
 * the Arc look (one on a skin's mod icons, one on text badges), a card on a skin's mod icons, and
 * a thumbnail on a skin's mod icons.
 */
import { builtinSceneLooks, withThumbnailSkin } from '@ord/core';
import { applyEdit } from '@ord/core/edit';
import type { EditTimeline, PlayFacts, TimelineEdit } from '@ord/core/edit';
import type { StudioProject } from '../src/project/project.ts';
import { FACTS, editContext, loadProject } from './project-fixtures.ts';

/** A play that failed, so that the time line has a failure effect and its sound. */
export const FAILED: PlayFacts = { ...FACTS, play: { ...FACTS.play, failTime: 5000 } };

/** The project described above, for a play that failed. */
export function wholeProject(): StudioProject {
  const base = loadProject('k', builtinSceneLooks(), null, FAILED);
  const make = (timeline: EditTimeline, edit: TimelineEdit): EditTimeline => {
    const made = applyEdit(timeline, edit, editContext(FAILED));
    if (!made.ok) throw new Error(made.reason);
    return made.timeline;
  };
  // Two leaderboards in the Arc look, which draws mod icons: one on a skin's, one on text badges.
  let timeline = base.timeline;
  const ids: string[] = [];
  for (let n = 0; n < 2; n += 1) {
    const before = new Set(timeline.video.flatMap((track) => track.clips.map((clip) => clip.id)));
    timeline = make(timeline, { op: 'addElement', type: 'leaderboard', at: 1000 });
    const id = timeline.video
      .flatMap((track) => track.clips)
      .find((clip) => !before.has(clip.id))!.id;
    timeline = make(timeline, { op: 'setLook', clips: [id], styleId: 'builtin:leaderboard.arc' });
    ids.push(id);
  }
  timeline = make(timeline, { op: 'setModIcons', clips: [ids[0]!], skinId: 'imported:icons' });
  const card = timeline.video
    .flatMap((track) => track.clips)
    .find((clip) => clip.kind === 'scene')!;
  timeline = make(timeline, { op: 'setModIcons', clips: [card.id], skinId: 'imported:icons' });
  return { ...base, timeline, thumbnail: withThumbnailSkin(base.thumbnail, 'imported:icons') };
}
