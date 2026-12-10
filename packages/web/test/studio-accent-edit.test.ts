/**
 * The accent of the Inspector's Theme section, without its DOM: what the clips selected share and the
 * edit it makes. Every clip has a theme of its own, so setting the accent edits the clips selected
 * and no other, in one step of the history.
 */
import { describe, expect, it } from 'vitest';
import { CLASSIC_THEME, classicThemeWithAccent, themeItemOf } from '@ord/core';
import { elementClipsOf, cardClipsOf } from '@ord/core/edit';
import type { StudioState } from '../src/project/studio-state.ts';
import { sharedValue } from '../src/studio/panel/theme-model.ts';
import { themeEdits } from '../src/studio/panel/look-edits.ts';
import { loadProject, newState, projectMemory } from './project-fixtures.ts';
import { builtinSceneLooks } from '@ord/core';

const PINK = '#ff5fa2';
const ACCENT = themeItemOf('accent')!;

/** The accent the clips share (null when they differ), as the section's heading shows it. */
const accentOf = (
  state: StudioState,
  clips: readonly { id: string; theme: Parameters<typeof sharedValue>[0][number] }[],
) => ({
  value: sharedValue(
    clips.map((clip) => clip.theme),
    ACCENT,
  ),
  onChange: (accent: string) => themeEdits(state, clips).set(ACCENT, accent),
});

function setup(): StudioState {
  return newState(loadProject('replay:1', builtinSceneLooks(), projectMemory()));
}

const accents = (state: StudioState): Map<string, string> =>
  new Map(
    [...elementClipsOf(state.timeline), ...cardClipsOf(state.timeline)].map((clip) => [
      clip.id,
      clip.theme.accent,
    ]),
  );

describe('the accent row of the inspector', () => {
  it('shows the accent the clips share, and none when they differ', () => {
    const state = setup();
    const [a, b] = elementClipsOf(state.timeline);
    expect(accentOf(state, [a!, b!]).value).toBe(CLASSIC_THEME.accent);
    accentOf(state, [a!]).onChange(PINK);
    const [changed, other] = elementClipsOf(state.timeline);
    expect(accentOf(state, [changed!]).value).toBe(PINK);
    expect(accentOf(state, [changed!, other!]).value).toBeNull();
  });

  it('sets the accent of the clips selected and of no other clip, element, card or look of new cards', () => {
    const state = setup();
    const before = accents(state);
    const looks = JSON.stringify(state.project.scenes);
    const thumbnail = JSON.stringify(state.project.thumbnail);
    const [a, b] = elementClipsOf(state.timeline);
    accentOf(state, [a!, b!]).onChange(PINK);
    for (const [id, accent] of accents(state)) {
      expect(accent, id).toBe(id === a!.id || id === b!.id ? PINK : before.get(id));
    }
    // The rest of the theme stays as it was, and so does everything the video does not hold in a clip.
    expect(elementClipsOf(state.timeline)[0]!.theme).toEqual(classicThemeWithAccent(PINK));
    expect(JSON.stringify(state.project.scenes)).toBe(looks);
    expect(JSON.stringify(state.project.thumbnail)).toBe(thumbnail);
  });

  it('is one step of the history that puts every accent back', () => {
    const state = setup();
    const before = accents(state);
    const [a, b, c] = elementClipsOf(state.timeline);
    accentOf(state, [a!, b!, c!]).onChange(PINK);
    expect(state.undoLabel).toBe('Theme accent of 3 clips');
    state.undo();
    expect(accents(state)).toEqual(before);
    expect(state.undoLabel).toBeNull();
  });

  it('changes a card’s accent without changing the looks of new cards', () => {
    const state = setup();
    const [card] = cardClipsOf(state.timeline);
    const looks = JSON.stringify(state.project.scenes);
    accentOf(state, [card!]).onChange(PINK);
    expect(cardClipsOf(state.timeline)[0]!.theme.accent).toBe(PINK);
    expect(JSON.stringify(state.project.scenes)).toBe(looks);
  });
});
