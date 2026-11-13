/**
 * The scenes of the studio's project: their looks, and when a card has settled.
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SCENE_STYLE,
  DEFAULT_YOUTUBE_TEMPLATES,
  defaultLayout,
  jobElements,
  templateDesign,
} from '@ord/core';
import type { StudioState } from '../src/project/studio-state.ts';
import { settingsScenes } from '../src/project/project.ts';
import { framePlanAt } from '@ord/core/edit';
import { settledTime } from '../src/studio/scene-inspector.ts';
import { StudioScenes } from '../src/studio/studio-scenes.ts';
import { FACTS, newState, newTimeline } from './project-fixtures.ts';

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
  it('know when a scene has settled', () => {
    expect(settledTime({ outMs: 400 }, 5000)).toBe(4599);
    expect(settledTime({ outMs: 400 }, 300)).toBe(0);
  });

  it('are shown at their settled moment, inside the card', () => {
    const layout = defaultLayout();
    const timeline = newTimeline(layout, FACTS);
    const frameMs = 1000 / 60;
    const clips = timeline.video.find((track) => track.id === 'cards')!.clips;
    const scenes = new StudioScenes({ state: state() });
    for (const clip of clips) {
      if (clip.kind !== 'scene') continue;
      const at = clip.start + scenes.settled(clip);
      const plan = framePlanAt(
        {
          timeline,
          facts: FACTS,
          frameMs,
          preview: true,
          offline: new Map(),
          elements: jobElements(layout, []),
          resolvedRects: new Map(),
          range: null,
        },
        at,
        at,
      );
      const layer = plan.layers.find((entry) => entry.kind === 'scene' && entry.clipId === clip.id);
      // The card is whole there: it has appeared and has not begun to go.
      expect(layer, clip.id).toBeDefined();
      expect(at).toBeGreaterThanOrEqual(clip.start);
      expect(at).toBeLessThan(clip.start + clip.duration);
    }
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
  });
});
