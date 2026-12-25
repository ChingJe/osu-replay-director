/**
 * The history moving while the playback loads again for a step that changed the look (Skip intro
 * moves where the play starts): an undo, two, or a new edit made before the load ends is not lost
 * or altered by the time line being fitted to the play that load brings.
 */
import { describe, expect, it } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import { DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import type { PlayFacts } from '@ord/core/edit';
import type { LoadLook } from '../src/project/load-look.ts';
import { ProjectHost } from '../src/studio/versions/project-host.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import { FACTS, LOAD_LOOK, loadStart } from './project-fixtures.ts';

const host = () =>
  new ProjectHost(
    { play: { kind: 'replay', hash: 'a'.repeat(32) } },
    builtinSceneLooks(),
    () => DEFAULT_TIMELINE_RULES,
    () => 1000 / 60,
    (opened) => Promise.resolve(opened),
    () => ({ title: 'Song', subtitle: 'Auto', beatmapMd5: null }),
  );
const context = () => ({ mediaLengths: new Map(), resolvedRects: new Map() });

/** The play with the intro skipped: it starts later. */
const SKIPPED: PlayFacts = { ...FACTS, play: { ...FACTS.play, start: FACTS.play.start + 4000 } };
const SKIPPED_LOOK: LoadLook = { ...LOAD_LOOK, skipIntro: false };

const firstClip = (state: StudioState): string =>
  state.committed.timeline.video
    .flatMap((track) => track.clips)
    .find((clip) => clip.kind === 'playfield')!.id;

const cursorSize = (state: StudioState, size: number): void => {
  expect(
    state.edit({ op: 'setPlayfieldLook', clips: [firstClip(state)], patch: { cursorSize: size } })
      .ok,
  ).toBe(true);
};

const timelineOf = (state: StudioState): string => JSON.stringify(state.committed.timeline);

/** A host with its play attached, and what a step that skips the intro gives once its play has loaded. */
function opened(): { projects: ProjectHost; state: StudioState; fitted: string } {
  const projects = host();
  const { state } = projects.attach(FACTS, context, LOAD_LOOK, loadStart(projects));
  const reference = host();
  const other = reference.attach(FACTS, context, LOAD_LOOK, loadStart(reference)).state;
  other.commit({ skipIntro: false }, 'Skip intro');
  expect(reference.attach(SKIPPED, context, SKIPPED_LOOK, loadStart(reference)).origin).toBe(
    'fitted',
  );
  return { projects, state, fitted: timelineOf(other) };
}

describe('a play that loads while the history moves', () => {
  it('leaves an undo made before the load ends as it is, and a redo gives the step fitted to the play', () => {
    const { projects, state, fitted } = opened();
    const before = JSON.stringify(state.committed);
    state.commit({ skipIntro: false }, 'Skip intro');
    const begun = loadStart(projects);
    expect(state.undo()).toBe('Skip intro');
    const attached = projects.attach(SKIPPED, context, SKIPPED_LOOK, begun);
    // The step the user is at is the one the undo gave, as it was.
    expect(attached.origin).toBe('kept');
    expect(JSON.stringify(state.committed)).toBe(before);
    expect(state.undoLabel).toBeNull();
    expect(state.redoLabel).toBe('Skip intro');
    // The playback is loaded again for what the project wants (the intro skipped): that is the
    // look of the step the redo gives, which was fitted to the play that was loaded.
    expect(state.redo()).toBe('Skip intro');
    expect(timelineOf(state)).toBe(fitted);
    expect(projects.attach(SKIPPED, context, SKIPPED_LOOK, loadStart(projects)).origin).toBe(
      'kept',
    );
    expect(state.undoLabel).toBe('Skip intro');
  });

  it('leaves two undos as they are', () => {
    const { projects, state } = opened();
    cursorSize(state, 1.5);
    const edited = JSON.stringify(state.committed);
    state.commit({ skipIntro: false }, 'Skip intro');
    const begun = loadStart(projects);
    state.undo();
    state.undo();
    expect(state.undoLabel).toBeNull();
    const before = JSON.stringify(state.committed);
    expect(before).not.toBe(edited);
    expect(projects.attach(SKIPPED, context, SKIPPED_LOOK, begun).origin).toBe('kept');
    expect(JSON.stringify(state.committed)).toBe(before);
    expect(state.redo()).toMatch(/^Cursor size/);
    expect(JSON.stringify(state.committed)).toBe(edited);
    expect(state.redo()).toBe('Skip intro');
    expect(state.redoLabel).toBeNull();
  });

  it('fits the step and the new edit after it that want the play that loaded', () => {
    const { projects, state } = opened();
    state.commit({ skipIntro: false }, 'Skip intro');
    const begun = loadStart(projects);
    cursorSize(state, 1.25);
    const attached = projects.attach(SKIPPED, context, SKIPPED_LOOK, begun);
    expect(attached.origin).toBe('fitted');
    expect(state.undoLabel).toMatch(/^Cursor size/);
    // Both are fitted to the play: nothing is left for another load to do.
    expect(projects.attach(SKIPPED, context, SKIPPED_LOOK, loadStart(projects)).origin).toBe(
      'kept',
    );
    const edited = timelineOf(state);
    expect(state.undo()).toMatch(/^Cursor size/);
    expect(state.undoLabel).toBe('Skip intro');
    expect(projects.attach(SKIPPED, context, SKIPPED_LOOK, loadStart(projects)).origin).toBe(
      'kept',
    );
    expect(state.redo()).toMatch(/^Cursor size/);
    expect(timelineOf(state)).toBe(edited);
  });

  it('does not fit a new step that wants another playback than the one that loaded', () => {
    const { projects, state } = opened();
    state.commit({ skipIntro: false }, 'Skip intro');
    const begun = loadStart(projects);
    const flat = SKIPPED_LOOK.skinId === 'builtin:flat' ? 'builtin:clean' : 'builtin:flat';
    expect(
      state.edit({ op: 'setPlayfieldLook', clips: [firstClip(state)], patch: { skinId: flat } }).ok,
    ).toBe(true);
    const label = state.undoLabel;
    const unfitted = timelineOf(state);
    const attached = projects.attach(SKIPPED, context, SKIPPED_LOOK, begun);
    expect(attached.origin).toBe('kept');
    expect(timelineOf(state)).toBe(unfitted);
    expect(state.undoLabel).toBe(label);
    // The playback made again for that step takes the fitting, as part of the step.
    const again = projects.attach(
      SKIPPED,
      context,
      { ...SKIPPED_LOOK, skinId: flat },
      loadStart(projects),
    );
    expect(again.origin).toBe('fitted');
    expect(state.undoLabel).toBe(label);
    expect(state.undo()).toBe(label);
    expect(state.undoLabel).toBe('Skip intro');
  });

  it('edits the step it is redone to with the facts of the play that loaded', () => {
    const { projects, state } = opened();
    state.commit({ skipIntro: false }, 'Skip intro');
    const begun = loadStart(projects);
    state.undo();
    projects.attach(SKIPPED, context, SKIPPED_LOOK, begun);
    // A redo before the playback is shown (it still loads sounds): the playback and the step are
    // the intro skipped, and no load follows.
    expect(state.redo()).toBe('Skip intro');
    expect(state.editContext().facts.first).toBe(SKIPPED);
    // That play is what the project was last fitted to: the same look with another play is a play
    // that changed by itself, which starts the history anew.
    const longer = { ...SKIPPED, play: { ...SKIPPED.play, end: SKIPPED.play.end + 3000 } };
    projects.attach(longer, context, SKIPPED_LOOK, loadStart(projects));
    expect(state.undoLabel).toBeNull();
  });

  it('copes with the step the load began for being dropped by a new edit after an undo', () => {
    const { projects, state } = opened();
    state.commit({ skipIntro: false }, 'Skip intro');
    const begun = loadStart(projects);
    state.undo();
    cursorSize(state, 1.75);
    const unfitted = timelineOf(state);
    const label = state.undoLabel;
    const attached = projects.attach(SKIPPED, context, SKIPPED_LOOK, begun);
    expect(attached.origin).toBe('kept');
    expect(timelineOf(state)).toBe(unfitted);
    expect(state.undoLabel).toBe(label);
    expect(state.redoLabel).toBeNull();
  });

  it('keeps the history when the playback loaded for the step the project is at', () => {
    const { projects, state, fitted } = opened();
    state.commit({ skipIntro: false }, 'Skip intro');
    const attached = projects.attach(SKIPPED, context, SKIPPED_LOOK, loadStart(projects));
    expect(attached.origin).toBe('fitted');
    expect(timelineOf(state)).toBe(fitted);
    expect(state.undoLabel).toBe('Skip intro');
  });
});
