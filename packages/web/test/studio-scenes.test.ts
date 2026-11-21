/**
 * The scenes of the studio's project: their looks.
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SCENE_STYLE,
  DEFAULT_YOUTUBE_TEMPLATES,
  defaultLayout,
  templateDesign,
} from '@ord/core';
import type { StudioState } from '../src/project/studio-state.ts';
import { settingsScenes } from '../src/project/project.ts';
import { StudioScenes } from '../src/studio/studio-scenes.ts';
import { newState, newTimeline } from './project-fixtures.ts';

function state(): StudioState {
  return newState({
    layout: defaultLayout(),
    theme: null,
    scenes: settingsScenes({ scenes: DEFAULT_SCENE_STYLE }),
    timeline: newTimeline(),
    inOut: { in: null, out: null },
    loudness: null,
    layoutPresetId: null,
    edited: false,
    thumbnail: templateDesign(),
    media: [],
    thumbnailSource: { kind: 'project' },
    youtube: { ...DEFAULT_YOUTUBE_TEMPLATES },
  });
}

describe('the scenes of the project', () => {
  it('look as the project says, and follow a change of style at once', () => {
    const studio = state();
    const scenes = new StudioScenes({ state: studio });
    expect(scenes.lookOf('results').styleId).toBe('builtin:results.classic');
    studio.commit(
      {
        scenes: {
          ...studio.project.scenes,
          results: { styleId: 'builtin:results.showcase', options: {} },
        },
      },
      'Style',
    );
    expect(scenes.lookOf('results').styleId).toBe('builtin:results.showcase');
  });
});
