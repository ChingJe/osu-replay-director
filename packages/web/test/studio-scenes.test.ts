/**
 * What the studio's monitor shows of the scenes: the card under the playhead in the project's look
 * and theme, the gameplay otherwise; the cards of the whole-video preview.
 */
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_STYLES,
  CLASSIC_THEME,
  DEFAULT_SCENE_STYLE,
  DEFAULT_YOUTUBE_TEMPLATES,
  defaultLayout,
  resolveSceneLooks,
  templateDesign,
} from '@ord/core';
import type { ComponentTheme, SceneKind, SceneLook } from '@ord/core';
import type { StudioState } from '../src/studio/studio-state.ts';
import { projectScenes } from '../src/playback/video-look.ts';
import { cardAlpha } from '../src/scenes/scene-timing.ts';
import { settingsScenes } from '../src/studio/project.ts';
import { settledTime } from '../src/studio/scene-inspector.ts';
import type { SceneInstant, SceneMonitor } from '../src/studio/scene-monitor.ts';
import { StudioScenes } from '../src/studio/studio-scenes.ts';
import { newState, newTimeline } from './project-fixtures.ts';

function state(): StudioState {
  return newState({
    layout: defaultLayout(),
    theme: null,
    scenes: settingsScenes({ scenes: DEFAULT_SCENE_STYLE }),
    timeline: newTimeline(),
    inOut: { in: null, out: null },
    presetId: null,
    edited: false,
    thumbnail: templateDesign(),
    thumbnailSource: { kind: 'project' },
    youtube: { ...DEFAULT_YOUTUBE_TEMPLATES },
  });
}

/** A scene monitor that records what it is asked to show. */
function fakeScenes() {
  const shown: ({ kind: SceneKind; look: SceneLook } & SceneInstant)[] = [];
  let hidden = 0;
  const scenes = {
    show(kind: SceneKind, look: SceneLook, _theme: ComponentTheme, at: SceneInstant) {
      shown.push({ kind, look, ...at });
      return true;
    },
    hide() {
      hidden++;
    },
  } as unknown as SceneMonitor;
  return { scenes, shown, hidden: () => hidden };
}

describe('the scenes on the monitor', () => {
  it('know when a scene has settled', () => {
    expect(settledTime({ outMs: 400 }, 5000)).toBe(4599);
    expect(settledTime({ outMs: 400 }, 300)).toBe(0);
  });

  it('show the card under the playhead in the project look, else the gameplay', () => {
    const studio = state();
    const { scenes, shown, hidden } = fakeScenes();
    const monitor: (string | null)[] = [];
    const view = new StudioScenes({
      state: studio,
      scenes,
      theme: () => CLASSIC_THEME,
      monitor: {
        setScene: (shown) => monitor.push(shown === null ? null : `${shown.kind}:${shown.name}`),
      },
      wake: () => {},
    });
    view.showStill({ kind: 'results', sceneTime: 8000, duration: 9000 });
    expect(view.shown).toBe('results');
    expect(monitor.at(-1)).toBe('results:Results');
    expect(shown.at(-1)).toMatchObject({ kind: 'results', duration: 9000, sceneTime: 8000 });
    expect(shown.at(-1)!.look.styleId).toBe('builtin:results.classic');
    // A change of style shows at once.
    studio.commit(
      {
        scenes: {
          ...studio.project.scenes,
          results: { styleId: 'builtin:results.showcase', options: {} },
        },
      },
      'Style',
    );
    view.showStill({ kind: 'results', sceneTime: 8000, duration: 9000 });
    expect(shown.at(-1)!.look.template.id).toBe('results-showcase');
    // Nothing under the playhead: the gameplay.
    view.showStill(null);
    expect(view.shown).toBeNull();
    expect(monitor.at(-1)).toBeNull();
    expect(hidden()).toBe(1);
    // The preview's cards: drawn without the monitor's tag, their elements fading with the card.
    view.showAt('results', 100, 2000);
    expect(shown.at(-1)).toMatchObject({ kind: 'results', sceneTime: 100, duration: 2000 });
    expect(shown.at(-1)!.alpha).toBeGreaterThan(0);
    expect(shown.at(-1)!.alpha).toBeLessThan(1);
    const results = resolveSceneLooks(projectScenes(studio.project), BUILTIN_STYLES).scenes.results;
    expect(shown.at(-1)!.alpha).toBe(cardAlpha(results.template, 100, 2000));
  });
});
