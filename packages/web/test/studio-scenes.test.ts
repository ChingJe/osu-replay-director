/**
 * The scenes of the studio's project: their looks, how much of a card shows, when it has settled.
 */
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_STYLES,
  DEFAULT_SCENE_STYLE,
  DEFAULT_YOUTUBE_TEMPLATES,
  defaultLayout,
  resolveSceneLooks,
  templateDesign,
} from '@ord/core';
import type { StudioState } from '../src/studio/studio-state.ts';
import { projectScenes } from '../src/playback/video-look.ts';
import { cardAlpha } from '../src/scenes/scene-timing.ts';
import { settingsScenes } from '../src/studio/project.ts';
import { settledTime } from '../src/studio/scene-inspector.ts';
import { StudioScenes } from '../src/studio/studio-scenes.ts';
import { newState, newTimeline } from './project-fixtures.ts';

function state(): StudioState {
  return newState({
    layout: defaultLayout(),
    theme: null,
    scenes: settingsScenes({ scenes: DEFAULT_SCENE_STYLE }),
    timeline: newTimeline(),
    inOut: { in: null, out: null },
    layoutPresetId: null,
    edited: false,
    thumbnail: templateDesign(),
    thumbnailSource: { kind: 'project' },
    youtube: { ...DEFAULT_YOUTUBE_TEMPLATES },
  });
}

describe('the scenes of the project', () => {
  it('know when a scene has settled', () => {
    expect(settledTime({ outMs: 400 }, 5000)).toBe(4599);
    expect(settledTime({ outMs: 400 }, 300)).toBe(0);
  });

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
    expect(scenes.lookOf('results').template.id).toBe('results-showcase');
    const results = resolveSceneLooks(projectScenes(studio.project), BUILTIN_STYLES).scenes.results;
    // The elements that follow a card fade with it.
    const both = { entrance: true, exit: true };
    const card = { scene: 'results', sceneTime: 100, sceneDuration: 2000, edges: both } as const;
    const fade = scenes.fade(card);
    expect(fade).toBeGreaterThan(0);
    expect(fade).toBeLessThan(1);
    expect(fade).toBe(cardAlpha(results.template, 100, 2000, both));
    // The side a transition takes over is at rest.
    expect(scenes.fade({ ...card, edges: { entrance: false, exit: true } })).toBe(1);
  });
});
