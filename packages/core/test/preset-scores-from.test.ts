/**
 * Where a leaderboard takes its scores from (`scoresFrom`) in a layout preset: it is an option of
 * the clip like its order, so a preset saves it and brings it back when applied, in a shape the
 * preset's check accepts; a preset saved before the choice existed has none and gives the website.
 */
import { describe, expect, it } from 'vitest';
import { elementClipsOf } from '../src/edit/element-look.ts';
import { applyLayoutPresetTracks } from '../src/edit/preset-tracks-apply.ts';
import { savedElementClips } from '../src/edit/preset-tracks.ts';
import { layoutPresetTracksOf } from '../src/edit/preset-tracks-save.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { boardQueryOf } from '../src/scenes/stored-options.ts';
import { scoresFromOf } from '../src/widgets/board-query.ts';
import { ok } from './edit-ops-fixtures.ts';
import { PROJECT_TRACKS, projectOf } from './project-fixtures.ts';

/** The first leaderboard of a time line made of the project fixture's tracks. */
function boardOf(timeline: ReturnType<typeof projectOf>) {
  return elementClipsOf(timeline).find((clip) => clip.type === 'leaderboard')!;
}

describe('a layout preset and the scores a leaderboard lists', () => {
  it('saves the choice of a leaderboard and brings it to the clip it is applied to', () => {
    const before = projectOf(PROJECT_TRACKS);
    const board = boardOf(before);
    const chosen = ok(before, {
      op: 'setLook',
      clips: [board.id],
      option: { key: 'scoresFrom', value: 'both' },
    }).timeline;
    const saved = layoutPresetTracksOf(chosen, 20);
    const savedBoard = savedElementClips(saved).find((clip) => clip.type === 'leaderboard')!;
    expect(savedBoard.options.scoresFrom).toBe('both');
    // Applied to a time line whose leaderboard takes the website's scores.
    const after = applyLayoutPresetTracks(projectOf(PROJECT_TRACKS), saved, { appears: {} });
    const applied = boardOf(after.timeline);
    expect(applied.options.scoresFrom).toBe('both');
    const query = boardQueryOf(BUILTIN_STYLES, {
      type: 'leaderboard',
      styleId: applied.styleId,
      options: applied.options,
    });
    expect(scoresFromOf(query)).toBe('both');
  });

  it('gives the website for a preset saved before the choice existed', () => {
    const before = projectOf(PROJECT_TRACKS);
    const chosen = ok(before, {
      op: 'setLook',
      clips: [boardOf(before).id],
      option: { key: 'scoresFrom', value: 'local' },
    }).timeline;
    const saved = structuredClone(layoutPresetTracksOf(chosen, 20));
    // What an older version saved: no such option.
    const savedBoard = savedElementClips(saved).find((clip) => clip.type === 'leaderboard')!;
    const { scoresFrom: _chosen, ...older } = savedBoard.options;
    savedBoard.options = older;
    const applied = boardOf(applyLayoutPresetTracks(chosen, saved, { appears: {} }).timeline);
    const query = boardQueryOf(BUILTIN_STYLES, {
      type: 'leaderboard',
      styleId: applied.styleId,
      options: applied.options,
    });
    expect(scoresFromOf(query)).toBe('website');
  });
});
