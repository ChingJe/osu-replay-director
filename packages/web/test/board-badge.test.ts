/** The mark of a clip that shows the play's place: its own scores and order on the time line. */
import { describe, expect, it } from 'vitest';
import { boardBadgeText } from '../src/studio/timeline/board-badge.ts';
import { newTimeline } from './project-fixtures.ts';
import { elementClipsOf } from '@ord/core/edit';

describe('the board mark of a clip', () => {
  const board = () => elementClipsOf(newTimeline()).find((clip) => clip.type === 'leaderboard')!;

  it('names the scores and the order a leaderboard ranks by', () => {
    const clip = board();
    expect(boardBadgeText(clip, 'horizontal')).toBe('Global · PP');
    clip.options = { ...clip.options, order: 'score', modsMode: 'replay' };
    expect(boardBadgeText(clip, 'horizontal')).toBe('Replay mods · Score');
    clip.options = { ...clip.options, modsMode: 'custom', modsCombos: 'HR,DT' };
    expect(boardBadgeText(clip, 'horizontal')).toBe('HR+DT · Score');
  });

  it('says where the scores come from when it is not the website', () => {
    const clip = board();
    clip.options = { ...clip.options, scoresFrom: 'local', order: 'score' };
    expect(boardBadgeText(clip, 'horizontal')).toBe('Local · Score');
    clip.options = { ...clip.options, scoresFrom: 'both', order: 'pp' };
    expect(boardBadgeText(clip, 'horizontal')).toBe('Global + local · PP');
    clip.options = { ...clip.options, scoresFrom: 'local', modsMode: 'replay' };
    expect(boardBadgeText(clip, 'horizontal')).toBe('Replay mods local · PP');
    clip.options = { ...clip.options, scoresFrom: 'osuWebsite' };
    expect(boardBadgeText(clip, 'horizontal')).toBe('Replay mods · PP');
  });

  it('is none for a clip that shows no place', () => {
    const pp = elementClipsOf(newTimeline()).find((clip) => clip.type === 'pp')!;
    expect(boardBadgeText(pp, 'horizontal')).toBeNull();
  });
});
