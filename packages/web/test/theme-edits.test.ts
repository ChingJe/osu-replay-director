/**
 * What the Theme section's changes do to the clips selected: each is one step of the history, named
 * after the row and the clips, written to every clip selected and to no other; a drag of a number
 * is one step as a whole; a reset goes back to each clip's own built-in theme and leaves out a clip
 * that has none.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_THEMES, builtinSceneLooks, themeItemOf } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { ElementClip } from '@ord/core/edit';
import type { StudioState } from '../src/project/studio-state.ts';
import { themeEdits } from '../src/studio/panel/look-edits.ts';
import { loadProject, newState, projectMemory } from './project-fixtures.ts';

const item = (id: string) => themeItemOf(id)!;

function setup(): { state: StudioState; clips: ElementClip[] } {
  const state = newState(loadProject('replay:1', builtinSceneLooks(), projectMemory()));
  return { state, clips: elementClipsOf(state.timeline).slice(0, 3) };
}

/** The clips of `ids` as the state has them now. */
const now = (state: StudioState, ids: readonly string[]): ElementClip[] =>
  elementClipsOf(state.timeline).filter((clip) => ids.includes(clip.id));

describe('the changes of the Theme section', () => {
  it('write an item to every clip selected in one step named after the row, and to no other clip', () => {
    const { state, clips } = setup();
    const [a, b, c] = clips;
    const before = JSON.stringify(c!.theme);
    themeEdits(state, [a!, b!]).set(item('text'), '#123456');
    expect(state.undoLabel).toBe('Theme text of 2 clips');
    expect(now(state, [a!.id, b!.id]).map((clip) => clip.theme.colours.text)).toEqual([
      '#123456',
      '#123456',
    ]);
    expect(JSON.stringify(now(state, [c!.id])[0]!.theme)).toBe(before);
    state.undo();
    expect(state.undoLabel).toBeNull();
  });

  it('name a single clip, and the judgement colours by their own names', () => {
    const { state, clips } = setup();
    themeEdits(state, [clips[0]!]).set(item('judgement.miss'), '#ff0000');
    expect(state.undoLabel).toBe(`Miss colour of ${state.undoLabel!.split(' of ')[1]}`);
    expect(state.undoLabel).toMatch(/^Miss colour of /);
  });

  it('make a drag of a number one step, shown while it goes on and gone when it is taken back', () => {
    const { state, clips } = setup();
    const edits = themeEdits(state, [clips[0]!]);
    const radius = item('card.radius');
    edits.preview(radius, 10);
    edits.preview(radius, 20);
    expect(state.undoLabel).toBeNull();
    edits.finish(radius);
    expect(now(state, [clips[0]!.id])[0]!.theme.card.radius).toBe(20);
    expect(state.undoLabel).toMatch(/^Card corners of /);
    state.undo();
    expect(state.undoLabel).toBeNull();
    edits.preview(radius, 30);
    edits.cancel();
    edits.finish(radius);
    expect(now(state, [clips[0]!.id])[0]!.theme.card.radius).toBe(clips[0]!.theme.card.radius);
  });

  it('take a whole built-in theme in one step, and put an item or the whole theme back', () => {
    const { state, clips } = setup();
    const ids = clips.map((clip) => clip.id);
    const edits = themeEdits(state, clips);
    edits.setBase('block');
    expect(state.undoLabel).toBe('Theme of 3 clips');
    expect(now(state, ids).every((clip) => clip.theme.baseId === 'block')).toBe(true);
    themeEdits(state, now(state, ids)).set(item('text'), '#010203');
    themeEdits(state, now(state, ids)).reset(item('text'));
    expect(state.undoLabel).toBe('Reset Theme text of 3 clips');
    expect(now(state, ids).map((clip) => clip.theme.colours.text)).toEqual(
      ids.map(() => BUILTIN_THEMES.block.colours.text),
    );
    themeEdits(state, now(state, ids)).set(item('card.radius'), 40);
    themeEdits(state, now(state, ids)).reset(null);
    expect(state.undoLabel).toBe('Reset theme of 3 clips');
    expect(now(state, ids).map((clip) => clip.theme.card.radius)).toEqual(
      ids.map(() => BUILTIN_THEMES.block.card.radius),
    );
  });

  it('put the four judgement colours back together in one step', () => {
    const { state, clips } = setup();
    const edits = themeEdits(state, [clips[0]!]);
    for (const id of ['judgement.great', 'judgement.ok', 'judgement.meh', 'judgement.miss']) {
      themeEdits(state, now(state, [clips[0]!.id])).set(item(id), '#0a0b0c');
    }
    edits.reset('judgements');
    expect(state.undoLabel).toMatch(/^Reset Judgements of /);
    const judgement = now(state, [clips[0]!.id])[0]!.theme.colours.judgement;
    expect(judgement).toEqual(
      BUILTIN_THEMES[clips[0]!.theme.baseId as 'classic'].colours.judgement,
    );
  });

  it('leave a clip that is not based on a built-in theme out of a reset, and do nothing when none is', () => {
    const { state, clips } = setup();
    const [a, b] = clips;
    // A hand-made theme: it names no built-in theme, so there is nothing to go back to.
    const own = { ...b!, theme: { ...b!.theme, baseId: 'mine' } };
    themeEdits(state, [a!, own]).set(item('text'), '#050505');
    const steps = state.undoLabel;
    themeEdits(state, [{ id: b!.id, theme: { ...b!.theme, baseId: 'mine' } }]).reset(null);
    // Nothing happened: no new step.
    expect(state.undoLabel).toBe(steps);
    themeEdits(
      state,
      now(state, [a!.id, b!.id]).map((clip) =>
        clip.id === b!.id ? { id: clip.id, theme: { ...clip.theme, baseId: 'mine' } } : clip,
      ),
    ).reset(item('text'));
    const [after] = now(state, [a!.id]);
    expect(after!.theme.colours.text).toBe(
      BUILTIN_THEMES[a!.theme.baseId as 'classic'].colours.text,
    );
    // The clip with the hand-made theme kept what it had.
    expect(now(state, [b!.id])[0]!.theme.colours.text).toBe('#050505');
  });
});
