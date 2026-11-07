/**
 * The scenes of the studio's project: their looks, how much of a card shows, when it has settled.
 */
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_STYLES,
  DEFAULT_SCENE_STYLE,
  DEFAULT_YOUTUBE_TEMPLATES,
  defaultLayout,
  jobElements,
  resolveSceneLooks,
  templateDesign,
} from '@ord/core';
import type { StudioState } from '../src/studio/studio-state.ts';
import { projectScenes } from '../src/playback/video-look.ts';
import { cardAlpha } from '../src/scenes/scene-timing.ts';
import { settingsScenes } from '../src/studio/project.ts';
import { effectiveTransition, framePlanAt } from '@ord/core/edit';
import type { SceneClip } from '@ord/core/edit';
import { settledTime, shownTime } from '../src/studio/scene-inspector.ts';
import { StudioScenes } from '../src/studio/studio-scenes.ts';
import { FACTS, newState, newTimeline } from './project-fixtures.ts';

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

  it('are shown at a moment the transitions beside them are not under way', () => {
    const layout = defaultLayout();
    const timeline = newTimeline(layout, FACTS);
    const frameMs = 1000 / 60;
    const context = { facts: FACTS, frameMs };
    const clips = timeline.video.find((track) => track.id === 'main')!.clips;
    const looks = resolveSceneLooks(projectScenes(state().project), BUILTIN_STYLES).scenes;
    let withWindows = 0;
    clips.forEach((clip, index) => {
      if (clip.kind !== 'scene') return;
      const joins = {
        into: effectiveTransition(timeline, clip.id, context),
        out:
          clips[index + 1] === undefined
            ? null
            : effectiveTransition(timeline, clips[index + 1]!.id, context),
      };
      const template = looks[clip.scene].template;
      const at = clip.start + shownTime(template, clip, joins);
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
      const layer = plan.layers.find(
        (entry) => entry.kind === 'scene' && entry.clipId === (clip as SceneClip).id,
      );
      expect(layer, clip.id).toMatchObject({ mix: 1, settle: null });
      if (joins.into?.kind !== 'cut' || joins.out?.kind !== 'cut') withWindows++;
      // Never before the card's own start nor after its end.
      expect(at).toBeGreaterThanOrEqual(clip.start);
      expect(at).toBeLessThan(clip.start + clip.duration);
    });
    // The default project has windows on its cards: the settled moment of the beatmap card lay in one.
    expect(withWindows).toBeGreaterThan(1);
    const beatmap = clips.find(
      (clip): clip is SceneClip => clip.kind === 'scene' && clip.scene === 'beatmapCard',
    )!;
    const raw = settledTime(looks.beatmapCard.template, beatmap.duration);
    const out = effectiveTransition(timeline, clips[clips.indexOf(beatmap) + 1]!.id, context)!;
    expect(beatmap.start + raw).toBeGreaterThanOrEqual(out.start);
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
