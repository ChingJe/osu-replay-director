/**
 * The skin of a clip's mod icons in what the player and an export draw from: it is on the clip's
 * look, and a clip that chose another skin (or none) is another look, with its own part.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, clipDrawsSkin } from '@ord/core';
import { applyEdit } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { clipLooks } from '../src/playback/video-look.ts';
import { editContext, newTimeline, withElement } from './project-fixtures.ts';

const SKIN = 'imported:Some skin';

/** A time line with two leaderboards in the Arc look, each on a track of its own. */
function twoBoards(): { timeline: EditTimeline; ids: [string, string] } {
  const first = withElement(newTimeline(), 'leaderboard');
  const second = withElement(first.timeline, 'leaderboard');
  const ids: [string, string] = [first.id, second.id];
  let timeline = second.timeline;
  for (const id of ids) {
    const result = applyEdit(
      timeline,
      { op: 'setLook', clips: [id], styleId: 'builtin:leaderboard.arc' },
      editContext(),
    );
    if (!result.ok) throw new Error(result.reason);
    timeline = result.timeline;
  }
  return { timeline, ids };
}

describe('the look of a clip with a skin for its mod icons', () => {
  it('has no skin unless the clip chose one (a clip that draws the skin’s images has its own)', () => {
    for (const look of clipLooks(newTimeline())) {
      expect(Object.hasOwn(look, 'skinId'), look.type).toBe(clipDrawsSkin(BUILTIN_STYLES, look));
    }
  });

  it('is another look than that of a clip of the same style that chose none', () => {
    const { timeline, ids } = twoBoards();
    const boards = (tl: EditTimeline) =>
      clipLooks(tl).filter((look) => look.styleId === 'builtin:leaderboard.arc');
    expect(boards(timeline)).toHaveLength(2);
    expect(new Set(boards(timeline).map((look) => look.look)).size).toBe(1);
    const chosen = applyEdit(
      timeline,
      { op: 'setModIcons', clips: [ids[0]], skinId: SKIN },
      editContext(),
    );
    if (!chosen.ok) throw new Error(chosen.reason);
    const looks = boards(chosen.timeline);
    expect(looks).toHaveLength(2);
    expect(looks.map((look) => look.skinId).sort()).toEqual([SKIN, undefined]);
    expect(new Set(looks.map((look) => look.look)).size).toBe(2);
  });
});
