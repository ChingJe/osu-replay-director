/** The mark of a clip that shows the play's place: its own scores and order on the time line. */
import { describe, expect, it } from 'vitest';
import { boardBadgeText } from '../src/studio/timeline/board-badge.ts';
import { newTimeline } from './project-fixtures.ts';
import { elementClipsOf } from '@ord/core/edit';

describe('the board mark of a clip', () => {
  const board = () => elementClipsOf(newTimeline()).find((clip) => clip.type === 'leaderboard')!;

  it('names the scores and the order a leaderboard ranks by', () => {
    const clip = board();
    expect(boardBadgeText(clip)).toBe('Global · PP');
    clip.options = { ...clip.options, order: 'score', modsMode: 'replay' };
    expect(boardBadgeText(clip)).toBe('Replay mods · Score');
    clip.options = { ...clip.options, modsMode: 'custom', modsCombos: 'HR,DT' };
    expect(boardBadgeText(clip)).toBe('HR+DT · Score');
  });

  it('is none for a clip that shows no place', () => {
    const pp = elementClipsOf(newTimeline()).find((clip) => clip.type === 'pp')!;
    expect(boardBadgeText(pp)).toBeNull();
  });
});
