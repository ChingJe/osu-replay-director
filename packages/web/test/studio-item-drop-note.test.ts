/**
 * When a drop of an element cannot go where it is pointed and nothing better is found, the plan
 * says so in a note. The label over the timeline carries that note, so that the ghost (already
 * where the clip really goes) does not look like a promise of the pointed place.
 */
import { describe, expect, it, vi } from 'vitest';
import { defaultLayout } from '@ord/core';
import { DEFAULT_BACKGROUNDS, DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import type { StudioProject } from '../src/project/project.ts';
import { FACTS, newState, newTimeline } from './project-fixtures.ts';

const NOTE = 'That track is locked; the clip was added over the play';

vi.mock('../src/studio/library-add.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/studio/library-add.ts')>();
  return {
    ...original,
    planElement: (...args: Parameters<typeof original.planElement>) => {
      const plan = original.planElement(...args);
      return typeof plan === 'string' ? plan : { ...plan, note: NOTE };
    },
  };
});

const { previewItemOnTimeline } = await import('../src/studio/drop/item-drop.ts');

describe('the label of a dragged element', () => {
  it('carries the plan’s note', () => {
    const state = newState(
      {
        layout: defaultLayout(),
        theme: null,
        scenes: {},
        timeline: newTimeline(),
        inOut: { in: null, out: null },
        loudness: null,
        layoutPresetId: null,
        edited: false,
        thumbnail: {},
        media: [],
        thumbnailSource: { kind: 'project' },
        youtube: {},
      } as unknown as StudioProject,
      FACTS,
    );
    const shown = previewItemOnTimeline(
      state,
      {
        scene: 'gameplay',
        playhead: 0,
        params: { rules: DEFAULT_TIMELINE_RULES, gameplayBackground: DEFAULT_BACKGROUNDS.gameplay },
        pictureMs: 5000,
        fit: () => {},
      },
      { id: 'd', item: { kind: 'custom', type: 'text' }, looked: null },
      null,
      1000,
    );
    expect(shown.preview.ok).toBe(true);
    expect(shown.preview.text).toContain(NOTE);
  });
});
