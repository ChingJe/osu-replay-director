/**
 * The layout's elements in the scenes other than the gameplay: which elements a scene's HUD
 * draws and in what order, when those with spans show (in the scene's clip time), the HUD they
 * show (the play's result), and how the renderer keeps one HUD per scene.
 */
import { Container, Text } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { CLASSIC_THEME, defaultLayout, defaultSkinIni, timelineFromProgram } from '@ord/core';
import type { ElementSpan, Game, PlacedElement, VideoScene, WidgetSources } from '@ord/core';
import { DEFAULT_PROGRAM_SETTINGS } from '@ord/core';
import { sceneSpans } from '../src/render/hud/gameplay-spans.ts';
import { Hud } from '../src/render/hud/hud.ts';
import { SceneHuds } from '../src/render/hud/scene-huds.ts';
import { computeLayout } from '../src/render/layout.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import type { VideoLook } from '../src/render/types.ts';
import { resultHud } from '../src/playback/result-hud.ts';

const WINDOWS = { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 120.5 };
const FULL_HD = { frame: computeLayout(1920, 1080), resolution: 1 };
const NO_TEXTURES = {
  image: () => null,
  animation: () => [],
  frameDuration: () => 1000,
  font: () => new Map(),
} as unknown as SkinTextures;

/** The run of a whole play: 2 misses, 97.5%. */
const RESULT = {
  score: 765_432,
  combo: 80,
  maxCombo: 412,
  accuracy: 0.975,
  health: 0.4,
  grade: 'A',
  counts: { count300: 400, count100: 10, count50: 3, countMiss: 2 },
} as unknown as Game;

function element(
  id: string,
  type: PlacedElement['type'],
  styleId: string,
  scenes: VideoScene[],
  options: PlacedElement['options'] = {},
): PlacedElement {
  return {
    id,
    type,
    styleId,
    options,
    rect: { x: 100, y: 100, width: 400, height: 80 },
    anchor: 'auto',
    rotation: 0,
    opacity: 1,
    locked: false,
    name: null,
    visible: true,
    scenes,
  };
}

/** The default layout (the skin's HUD in the gameplay) with elements in the scenes. */
function look(spans: ElementSpan[] = []): VideoLook {
  const layout = defaultLayout();
  layout.elements.unshift(
    // Before the playfield in the order: behind it in the gameplay, over the card in a scene.
    element('custom-1', 'text', 'builtin:text.plain', ['results'], { text: '{acc}% {status}' }),
  );
  layout.elements.push(
    // (A picture: the widgets measure their text, which needs a canvas these tests do not have.)
    element('picture', 'image', 'builtin:image.plain', ['gameplay', 'results'], { file: '' }),
    element('custom-2', 'text', 'builtin:text.plain', ['playerCard', 'failCard'], {
      text: 'Hello',
    }),
  );
  const timeline = timelineFromProgram({ ...DEFAULT_PROGRAM_SETTINGS, segments: [] });
  return { layout, theme: CLASSIC_THEME, spans: { clips: timeline.clips, spans } };
}

const texts = (container: Container): string[] => {
  const found: string[] = [];
  const walk = (node: Container): void => {
    if (node instanceof Text && node.visible) found.push(node.text);
    for (const child of node.children) walk(child as Container);
  };
  walk(container);
  return found;
};

function hudOf(video: VideoLook, scene: VideoScene): Hud {
  const hud = new Hud(NO_TEXTURES, defaultSkinIni(), WINDOWS, video, scene);
  hud.layout(FULL_HD);
  return hud;
}

describe('the elements of a scene', () => {
  it('are those of the scene, all over its card in the layout order', () => {
    const video = look();
    const results = hudOf(video, 'results');
    expect(results.empty).toBe(false);
    expect(results.below.children).toHaveLength(0);
    expect([...results.boxes(FULL_HD.frame).keys()]).toEqual(['custom-1', 'picture']);
    expect(results.container.children).toHaveLength(2);
    expect([...hudOf(video, 'playerCard').boxes(FULL_HD.frame).keys()]).toEqual(['custom-2']);
    expect([...hudOf(video, 'failCard').boxes(FULL_HD.frame).keys()]).toEqual(['custom-2']);
    expect(hudOf(video, 'beatmapCard').empty).toBe(true);
    // The gameplay's HUD has none of the scenes' own.
    const gameplay = hudOf(video, 'gameplay');
    expect(gameplay.boxes(FULL_HD.frame).has('custom-1')).toBe(false);
    expect(gameplay.boxes(FULL_HD.frame).has('picture')).toBe(true);
    for (const hud of [results, gameplay]) hud.destroy();
  });

  it('show the play’s result', () => {
    const hud = hudOf(look(), 'results');
    const state = resultHud(RESULT, null, 90_000);
    hud.update({ ...state, videoTime: 0 }, 90_000, null, 0);
    expect(texts(hud.container)).toContain('97.50% 2 MISSES');
    hud.destroy();
  });

  it('show by their spans in the time of the scene’s clip', () => {
    const video = look([
      { elementId: 'custom-1', clipId: 'results', start: 1000, end: 2000 },
      // Spans elsewhere only: never in the results.
      { elementId: 'picture', clipId: 'gameplay-1', start: null, end: null },
    ]);
    const hud = hudOf(video, 'results');
    const [text, picture] = hud.container.children;
    const at = (clipTime: number): [boolean, boolean] => {
      hud.update(resultHud(RESULT, null, 0), 0, null, clipTime);
      return [text!.visible, picture!.visible];
    };
    expect(at(500)).toEqual([false, false]);
    expect(at(1500)).toEqual([true, false]);
    expect(at(2000)).toEqual([false, false]);
    hud.destroy();
  });
});

describe('the clips of the scenes', () => {
  const { clips } = timelineFromProgram({ ...DEFAULT_PROGRAM_SETTINGS, segments: [] });

  it('give the spans of their own clip only, whole ones throughout', () => {
    const spans = sceneSpans(
      {
        clips,
        spans: [
          { elementId: 'a', clipId: 'fail', start: 3000, end: null },
          { elementId: 'a', clipId: 'results', start: null, end: 500 },
          { elementId: 'b', clipId: 'gameplay-1', start: null, end: null },
        ],
      },
      'failCard',
    );
    expect(spans.get('a')?.anyClip).toEqual([[3000, Number.POSITIVE_INFINITY]]);
    expect(spans.get('a')?.byClip.get('fail')).toEqual([[3000, Number.POSITIVE_INFINITY]]);
    expect(spans.get('b')?.anyClip).toEqual([]);
  });
});

describe('the HUD of the result', () => {
  it('is the run of the whole play, its widgets at the end', () => {
    const sources = {
      failTime: null,
      performance: { points: [{ time: 50_000, pp: 120 }], fc: null, ss: null },
      difficulty: null,
      leaderboard: null,
      player: null,
      bpm: [],
      firstObjectTime: 0,
      lastObjectEnd: 80_000,
      introStart: 0,
      clockRate: 1,
      mods: [],
      client: 'stable',
      playerName: 'Someone',
    } as unknown as WidgetSources;
    const state = resultHud(RESULT, sources, 90_000);
    expect(state).toMatchObject({
      score: 765_432,
      combo: 80,
      maxCombo: 412,
      accuracy: 0.975,
      showSkip: false,
      countdown: null,
      judgements: { count300: 400, count100: 10, count50: 3, countMiss: 2 },
      widgetSources: sources,
    });
    expect(state.widgets?.pp.current).toBe(120);
    expect(resultHud(RESULT, null, 0).widgets).toBeNull();
  });
});

describe('the scenes’ HUDs of a renderer', () => {
  it('are made with the look for every scene an element shows in, before any is drawn', () => {
    const made: VideoScene[] = [];
    const huds = new SceneHuds((video, scene) => {
      made.push(scene);
      return new Hud(NO_TEXTURES, defaultSkinIni(), WINDOWS, video, scene);
    }, look());
    // Their pictures and videos are in use before an export prepares its first frame.
    expect(made).toEqual(['playerCard', 'results', 'failCard']);
    // A look whose elements show in the beatmap card too makes its HUD at once.
    const more = look();
    more.layout.elements.at(-1)!.scenes = ['beatmapCard'];
    huds.setLook(more);
    expect(made).toContain('beatmapCard');
    huds.destroy();
  });

  it('are made once per scene, kept while only places change, made again otherwise', () => {
    const made: VideoScene[] = [];
    const huds = new SceneHuds((video, scene) => {
      made.push(scene);
      return new Hud(NO_TEXTURES, defaultSkinIni(), WINDOWS, video, scene);
    }, look());
    huds.layout(FULL_HD);
    const shot = { state: resultHud(RESULT, null, 0), time: 0, clipTime: 0, alpha: 1 };
    const first = huds.show({ ...shot, scene: 'results' });
    // Faded with the scene's card.
    expect(huds.show({ ...shot, scene: 'results', alpha: 0.25 }).container.alpha).toBe(0.25);
    expect(first.container.alpha).toBe(0.25);
    expect(huds.show({ ...shot, scene: 'results' })).toBe(first);
    const moved = look();
    moved.layout.elements[0]!.rect = { x: 300, y: 300, width: 400, height: 80 };
    huds.setLook(moved);
    expect(huds.get('results')).toBe(first);
    expect(first.boxes(FULL_HD.frame).get('custom-1')).toMatchObject({ x: 300 });
    const other = look();
    other.layout.elements[0]!.options = { text: 'Changed' };
    const holder = new Container();
    holder.addChild(first.container);
    huds.setLook(other);
    // Dropped, and taken out of where it was drawn.
    expect(holder.children).toHaveLength(0);
    expect(huds.get('results')).not.toBe(first);
    // Every HUD is made again at once (an element's options are part of each one's structure).
    expect(made).toEqual([
      'playerCard',
      'results',
      'failCard',
      'playerCard',
      'results',
      'failCard',
    ]);
    huds.setShown(false);
    expect(huds.get('playerCard').container.visible).toBe(false);
    huds.destroy();
  });
});
