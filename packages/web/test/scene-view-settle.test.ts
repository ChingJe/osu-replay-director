/**
 * A card's background settling into the play's: at 0 the template's own blur, dimming and size, at
 * 1 no blur (so no filter), the play's dimming and the size that just covers the frame, between
 * them linear; the blur is set only when it changes.
 */
import { Texture } from 'pixi.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  BUILTIN_LAYOUT_PRESETS,
  BUILTIN_STYLES,
  DEFAULT_SCENE_STYLE,
  resolveSceneLooks,
} from '@ord/core';
import type { SceneTemplate } from '@ord/core';
import { PixiSceneView, SCENE_AT_REST } from '../src/scenes/scene-view.ts';
import { sampleSceneData } from '../../../test-support/scene-data.ts';
import { settingsScenes } from '../src/project/project.ts';

// PixiJS asks a canvas for a WebGL context to learn the shader precision the first time a filter is
// made; there is no page here, so it is given one that answers.
beforeAll(() => {
  const gl = { getShaderPrecisionFormat: () => ({ precision: 23 }), getExtension: () => null };
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => gl }) });
});
afterAll(() => vi.unstubAllGlobals());

const THEME = BUILTIN_LAYOUT_PRESETS.find((preset) => preset.id === 'builtin:showcase')!.theme;

/** A card with a blurred, dimmed beatmap background and nothing on it, over a one-pixel picture. */
function view() {
  const base = resolveSceneLooks(settingsScenes({ scenes: DEFAULT_SCENE_STYLE }), BUILTIN_STYLES)
    .scenes.beatmapCard;
  const template: SceneTemplate = {
    ...base.template,
    elements: [],
    background: { kind: 'beatmap', blur: 40, dim: 0.5, colour: '#000000' },
  };
  const scene = new PixiSceneView(
    { template, options: base.options },
    sampleSceneData({ online: false, failed: false }),
    THEME,
    { background: Texture.WHITE, avatar: null },
  );
  scene.layout({ width: 1920, height: 1080 });
  // The parts of the card's background view: its picture, its blur filter and its dimming layer.
  const { picture, blur, dimming } = (
    scene as unknown as {
      background: {
        picture: { scale: { x: number }; filters: unknown };
        blur: { strength: number };
        dimming: { alpha: number };
      };
    }
  ).background;
  return { scene, inner: { backdrop: picture, blur, dimming } };
}

const settle = (progress: number | null) => ({
  ...SCENE_AT_REST,
  settle: progress,
  playDim: 0.9,
});

describe('a card’s background settling into the play’s', () => {
  it('is the template’s own look at 0, none of its blur at 1, and between them in between', () => {
    const { scene, inner } = view();
    scene.update(1000, 5000, settle(null));
    expect(inner.blur.strength).toBe(40);
    expect(inner.dimming.alpha).toBe(0.5);
    // Room for the blur at the edges of the frame: the one-pixel picture is scaled to cover it.
    expect(inner.backdrop.scale.x).toBe(1920 + 160);
    scene.update(1000, 5000, settle(0));
    expect(inner.blur.strength).toBe(40);
    expect(inner.dimming.alpha).toBe(0.5);
    scene.update(1000, 5000, settle(0.5));
    expect(inner.blur.strength).toBe(20);
    expect(inner.dimming.alpha).toBeCloseTo(0.7, 12);
    expect(inner.backdrop.scale.x).toBe(1920 + 80);
    expect(inner.backdrop.filters).not.toBeNull();
    scene.update(1000, 5000, settle(1));
    expect(inner.dimming.alpha).toBeCloseTo(0.9, 12);
    // No blur is no filter, and the picture covers the frame exactly.
    expect(inner.backdrop.filters).toBeNull();
    expect(inner.backdrop.scale.x).toBe(1920);
    // Back to the template's look.
    scene.update(1000, 5000, settle(null));
    expect(inner.blur.strength).toBe(40);
    expect(inner.backdrop.filters).not.toBeNull();
    scene.destroy();
  });

  it('sets the blur only when it changes', () => {
    const { scene, inner } = view();
    let sets = 0;
    let strength = inner.blur.strength;
    Object.defineProperty(inner.blur, 'strength', {
      get: () => strength,
      set: (value: number) => {
        sets++;
        strength = value;
      },
    });
    scene.update(1000, 5000, settle(0.5));
    const first = sets;
    expect(first).toBeLessThanOrEqual(1);
    scene.update(1100, 5000, settle(0.5));
    scene.update(1200, 5000, settle(0.5));
    expect(sets).toBe(first);
    scene.update(1200, 5000, settle(0.75));
    expect(sets).toBe(first + 1);
    scene.destroy();
  });
});
