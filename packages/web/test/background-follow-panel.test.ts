/** The panel shows Follow cursor as a percentage; the clip keeps a share of the frame. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clipPlaces } from '@ord/core/edit';
import { clipPanel } from '../src/studio/panel/clip-panel.ts';
import type { PanelContext } from '../src/studio/panel/context.ts';
import { allOf, installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';
import { newState } from './project-fixtures.ts';
import { wholeProject } from './skin-project.ts';

beforeEach(() => {
  installFakeDom();
  const create = document.createElement;
  document.createElement = ((tag: string) => {
    const made = create(tag) as unknown as FakeElement;
    Object.assign(made.style, { setProperty: () => {} });
    return made;
  }) as never;
  vi.stubGlobal('window', { addEventListener: () => {}, innerWidth: 1280, innerHeight: 720 });
});
afterEach(() => vi.unstubAllGlobals());

describe('the Follow cursor field of a background clip', () => {
  it('sets the clip to the percentage typed', () => {
    const state = newState(wholeProject());
    const background = state.timeline.video
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'background')!;
    state.select({ clips: [background.id] });
    const ctx = {
      state,
      playhead: 0,
      frameMs: 10,
      facts: { first: {}, others: [] },
      boxes: new Map(),
      sceneData: null,
      replayMods: [],
      drawnMods: [],
      websiteLine: () => null,
      refreshFiles: () => {},
      files: {},
      styleFolds: { isOpen: () => false, setOpen: () => {}, isFolded: () => false },
      keys: {
        selection: null,
        curve: { update: () => {}, element: document.createElement('div') },
      },
    } as unknown as PanelContext;
    const rows = clipPanel(ctx, background.id) as unknown as FakeElement[];
    for (const row of rows) document.body.append(row as unknown as Node);
    const field = rows.flatMap((row) => allOf(row, '[data-field="background-follow"]'))[0]!;
    Object.assign(field, { value: '10', valueAsNumber: 10 });
    field.dispatch('change');
    expect(clipPlaces(state.timeline).get(background.id)!.clip).toMatchObject({ follow: 0.1 });
  });
});
