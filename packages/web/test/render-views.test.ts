import { Container, Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { defaultSkinIni } from '@ord/core';
import type { RenderContext } from '../src/render/context.ts';
import { Hud } from '../src/render/hud.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import { ShakeTimes } from '../src/render/shakes.ts';
import { JudgementSprite } from '../src/render/views/judgement-sprite.ts';

/** The part of a render context a judgement sprite reads. */
function judgementContext(hideHit300: boolean): { context: RenderContext; layer: Container } {
  const layer = new Container();
  const context = {
    hideHit300,
    layers: { judgements: layer },
    textures: { animation: () => [Texture.WHITE] },
    frameDuration: () => 16,
    modernSkin: true,
    circleScale: 1,
  } as unknown as RenderContext;
  return { context, layer };
}

describe('the judgement sprite', () => {
  it('leaves out the 300s when they are hidden, and only those', () => {
    const { context, layer } = judgementContext(true);
    const sprite = new JudgementSprite(context);
    sprite.attach();
    const shown = layer.children[0]!;
    sprite.update(1050, { result: 300, judgedTime: 1000 }, 0, 0, 1);
    expect(shown.visible).toBe(false);
    sprite.update(1050, { result: 100, judgedTime: 1000 }, 0, 0, 1);
    expect(shown.visible).toBe(true);
  });

  it('shows the 300s when asked to', () => {
    const { context, layer } = judgementContext(false);
    const sprite = new JudgementSprite(context);
    sprite.attach();
    sprite.update(1050, { result: 300, judgedTime: 1000 }, 0, 0, 1);
    expect(layer.children[0]!.visible).toBe(true);
  });
});

describe('the shake times', () => {
  const shake = (objectIndex: number, time: number) => ({
    type: 'shake' as const,
    objectIndex,
    time,
  });

  it('remembers the last shake of each object', () => {
    const shakes = new ShakeTimes(3);
    shakes.update(100, [shake(1, 90), shake(7, 95), shake(-1, 95)]);
    shakes.update(200, undefined);
    expect([0, 1, 2].map((index) => shakes.at(index))).toEqual([-Infinity, 90, -Infinity]);
  });

  it('forgets the shakes after a time the clock goes back to', () => {
    const shakes = new ShakeTimes(2);
    shakes.update(500, [shake(0, 300), shake(1, 480)]);
    shakes.update(400, []);
    expect(shakes.at(0)).toBe(300);
    expect(shakes.at(1)).toBe(-Infinity);
  });

  it('forgets everything on reset', () => {
    const shakes = new ShakeTimes(1);
    shakes.update(500, [shake(0, 300)]);
    shakes.reset();
    expect(shakes.at(0)).toBe(-Infinity);
  });
});

describe('the HUD', () => {
  /** A skin without any HUD image: everything built in. */
  const textures = {
    image: () => null,
    animation: () => [],
    font: () => new Map([...'0123456789x.%,'].map((glyph) => [glyph, Texture.WHITE])),
  } as unknown as SkinTextures;
  const state = { score: 1000, combo: 12, accuracy: 1, health: 1 };
  /** The combo counter and its pop, the last two of the score-side parts. */
  const comboParts = (hud: Hud) => hud.container.children.slice(5, 7);

  it('hides the combo with the "hide UI" parts, and shows it again', () => {
    const hud = new Hud(textures, defaultSkinIni());
    hud.update(1000, state, false);
    expect(comboParts(hud)[1]!.visible).toBe(true);
    hud.setHidden({
      score: false,
      combo: true,
      health: false,
      skip: false,
      countdown: false,
      judgements: false,
      cursor: false,
    });
    // Just after the combo grew, while its pop would show.
    hud.update(1016, { ...state, combo: 13 }, false);
    expect(comboParts(hud).map((part) => part.visible)).toEqual([false, false]);
    hud.setHidden(null);
    hud.update(1032, state, false);
    expect(comboParts(hud)[1]!.visible).toBe(true);
  });
});
