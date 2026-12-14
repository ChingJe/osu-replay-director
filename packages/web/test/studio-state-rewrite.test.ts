// A rewrite of the project replaces it in every state the history holds and the drag shows, and is
// no step: an undo goes back to what the person did, not to what a program made of the project.
import { describe, expect, it } from 'vitest';
import type { StudioProject } from '../src/project/project.ts';
import { SKIN_LOOK, newState, newTimeline } from './project-fixtures.ts';

function project(): StudioProject {
  return {
    scenes: {} as StudioProject['scenes'],
    timeline: newTimeline(),
    inOut: { in: null, out: null },
    loudness: null,
    ...SKIN_LOOK,
    layoutPresetId: null,
    thumbnail: {} as StudioProject['thumbnail'],
    media: [],
    youtube: {} as StudioProject['youtube'],
  };
}

const marked = (value: StudioProject, mark: string): StudioProject => ({
  ...value,
  layoutPresetId: mark,
});

describe('StudioState.rewrite', () => {
  it('changes every state of the history, and is no step of it', () => {
    const state = newState(project());
    state.edit({ op: 'move', clips: ['results'], delta: 100, alone: false });
    state.edit({ op: 'move', clips: ['results'], delta: 100, alone: false });
    state.undo();
    const labels = [state.undoLabel, state.redoLabel, state.undoStep];
    expect(state.rewrite((value) => marked(value, 'new'))).toBe(true);
    expect(state.projects.map((entry) => entry.layoutPresetId)).toEqual(['new', 'new', 'new']);
    expect([state.undoLabel, state.redoLabel, state.undoStep]).toEqual(labels);
    // Going back and forth finds the same mark everywhere.
    state.undo();
    expect(state.project.layoutPresetId).toBe('new');
    state.redo();
    state.redo();
    expect(state.project.layoutPresetId).toBe('new');
  });

  it('changes the project a drag shows, so that ending the drag does not bring the old one back', () => {
    const state = newState(project());
    state.previewEdit({ op: 'move', clips: ['results'], delta: 100, alone: false });
    expect(state.dragging).toBe(true);
    state.rewrite((value) => marked(value, 'new'));
    expect(state.project.layoutPresetId).toBe('new');
    state.finish('Move');
    expect(state.committed.layoutPresetId).toBe('new');
    state.undo();
    expect(state.committed.layoutPresetId).toBe('new');
  });

  it('tells nothing, and keeps the project, when the change changes nothing', () => {
    const state = newState(project());
    const heard: string[] = [];
    state.subscribe((change) => heard.push(change));
    const before = state.projects;
    expect(state.rewrite((value) => value)).toBe(false);
    expect(heard).toEqual([]);
    expect(state.projects).toEqual(before);
  });

  it('makes an edit with an `after` step one step, with the change made to its result', () => {
    const state = newState(project());
    state.edit({ op: 'move', clips: ['results'], delta: 100, alone: false }, {}, (value) =>
      marked(value, 'after'),
    );
    expect(state.committed.layoutPresetId).toBe('after');
    state.undo();
    expect(state.committed.layoutPresetId).toBeNull();
  });
});
