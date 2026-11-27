/**
 * One leaderboard's data is loaded for all of them: the first leaderboard clip that is on says
 * which (the inspector shows the Data rows of the others disabled).
 */
import { describe, expect, it } from 'vitest';
import { elementClipsOf } from '@ord/core/edit';
import type { ElementClip } from '@ord/core/edit';
import { leaderboardDataFollows } from '../src/playback/widget-sources.ts';
import { newTimeline } from './project-fixtures.ts';

describe('leaderboardDataFollows', () => {
  it('is true for the first leaderboard clip that is on only', () => {
    const timeline = newTimeline();
    const first = elementClipsOf(timeline).find((clip) => clip.type === 'leaderboard')!;
    const second: ElementClip = {
      ...structuredClone(first),
      id: 'board-2',
      start: first.start + 5000,
    };
    timeline.video.push({
      id: 'board-2',
      name: '',
      group: null,
      locked: false,
      kind: 'video',
      disabled: false,
      clips: [second],
      transitions: [],
    } as unknown as (typeof timeline.video)[number]);
    expect(leaderboardDataFollows(timeline, first.id)).toBe(true);
    expect(leaderboardDataFollows(timeline, 'board-2')).toBe(false);
    // With the first one turned off, the second is the one.
    (first as { disabled: boolean }).disabled = true;
    expect(leaderboardDataFollows(timeline, 'board-2')).toBe(true);
    expect(leaderboardDataFollows(timeline, first.id)).toBe(false);
  });
});
