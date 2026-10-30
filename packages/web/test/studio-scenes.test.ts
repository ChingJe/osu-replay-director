/**
 * What the studio's monitor shows of the scenes: the scene of the scene or failure clip selected,
 * settled (everything appeared), in the project's look and theme; the gameplay otherwise, while
 * the studio is closed, or while the whole video is previewed (which shows its own scenes).
 */
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_STYLES,
  CLASSIC_THEME,
  DEFAULT_PROGRAM_SETTINGS,
  DEFAULT_SCENE_STYLE,
  DEFAULT_YOUTUBE_TEMPLATES,
  defaultLayout,
  resolveSceneLooks,
  templateDesign,
  timelineFromProgram,
} from '@ord/core';
import type { ComponentTheme, SceneKind, SceneLook } from '@ord/core';
import { projectScenes } from '../src/playback/video-look.ts';
import { cardAlpha } from '../src/scenes/scene-timing.ts';
import { settingsScenes } from '../src/studio/project.ts';
import { addCustomElement } from '../src/studio/layout-edit.ts';
import { selectListedElement, selectedScene, settledTime } from '../src/studio/scene-inspector.ts';
import type { SceneInstant, SceneMonitor } from '../src/studio/scene-monitor.ts';
import { StudioScenes } from '../src/studio/studio-scenes.ts';
import { StudioState } from '../src/studio/studio-state.ts';

function state(): StudioState {
  return new StudioState({
    layout: defaultLayout(),
    theme: null,
    scenes: settingsScenes({ scenes: DEFAULT_SCENE_STYLE }),
    timeline: timelineFromProgram({ ...DEFAULT_PROGRAM_SETTINGS, segments: [] }),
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
  it('know the scene of the clip selected and when it has settled', () => {
    const studio = state();
    expect(selectedScene(studio)).toBeNull();
    studio.selectClip('results');
    expect(selectedScene(studio)).toEqual({ kind: 'results', duration: 9000 });
    studio.selectClip('fail');
    expect(selectedScene(studio)?.kind).toBe('failCard');
    studio.selectClip('gameplay-1');
    expect(selectedScene(studio)).toBeNull();
    studio.selectClip('player-card');
    studio.selectElement('pp');
    // The element was selected last: the inspector and the monitor show it.
    expect(selectedScene(studio)).toBeNull();
    expect(settledTime({ outMs: 400 }, 5000)).toBe(4599);
    expect(settledTime({ outMs: 400 }, 300)).toBe(0);
  });

  it('stay on the scene while an element of it is selected after its clip', () => {
    const studio = state();
    const added = addCustomElement(studio.layout, 'text', 'results')!;
    studio.commit({ layout: added.layout }, 'Add');
    studio.selectClip('results');
    studio.selectElement(added.id);
    expect(selectedScene(studio)?.kind).toBe('results');
    // Nothing selected on the scene (a click beside its elements): the scene stays.
    studio.selectElement(null);
    expect(selectedScene(studio)?.kind).toBe('results');
    // From the layers: an element of the scene keeps it, any other goes back to the gameplay.
    selectListedElement(studio, added.id);
    expect(selectedScene(studio)?.kind).toBe('results');
    expect(studio.clip).toBe('results');
    selectListedElement(studio, 'pp');
    expect(selectedScene(studio)).toBeNull();
    expect(studio.clip).toBeNull();
    expect(studio.element).toBe('pp');
    // A scene the element does not show in.
    studio.selectClip('player-card');
    studio.selectElement(added.id);
    expect(selectedScene(studio)).toBeNull();
  });

  it('show the scene of the clip selected in the project look, else the gameplay', () => {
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
    studio.selectClip('results');
    view.sync(true, false);
    expect(view.shown).toBe('results');
    expect(monitor.at(-1)).toBe('results:Results');
    // Settled: its elements whole.
    expect(shown.at(-1)).toMatchObject({ kind: 'results', duration: 9000, alpha: 1 });
    expect(shown.at(-1)!.look.styleId).toBe('builtin:results.classic');
    expect(shown.at(-1)!.sceneTime).toBe(9000 - shown.at(-1)!.look.template.outMs - 1);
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
    view.sync(true, false);
    expect(shown.at(-1)!.look.template.id).toBe('results-showcase');
    // Closed: the gameplay.
    view.sync(false, false);
    expect(view.shown).toBeNull();
    expect(monitor.at(-1)).toBeNull();
    expect(hidden()).toBe(1);
    // While previewing, the preview's own scenes are left alone.
    view.sync(true, true);
    expect(hidden()).toBe(1);
    expect(view.showAt('failCard', 100, 2000)).toBe(true);
    const failCard = resolveSceneLooks(projectScenes(studio.project), BUILTIN_STYLES).scenes
      .failCard.template;
    // The failure card's elements are timed in the failure clip, after the failure effect.
    const effectMs = (
      studio.timeline.clips.find((clip) => clip.kind === 'fail') as { effectMs: number }
    ).effectMs;
    expect(shown.at(-1)).toMatchObject({
      kind: 'failCard',
      sceneTime: 100,
      duration: 2000,
      clipTime: effectMs + 100,
      // Its elements fade in with its card.
      alpha: cardAlpha(failCard, 100, 2000),
    });
    expect(shown.at(-1)!.alpha).toBeGreaterThan(0);
    expect(shown.at(-1)!.alpha).toBeLessThan(1);
  });
});
