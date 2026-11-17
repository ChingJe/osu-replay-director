import { Container, Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { BUILTIN_ELEMENTS, NO_KEYS, defaultSkinIni } from '@ord/core';
import type { ComboView } from '../src/render/anim/combo-view.ts';
import type { RenderContext } from '../src/render/context.ts';
import { AccuracyCounter } from '../src/render/hud/accuracy.ts';
import { ComboCounter } from '../src/render/hud/combo.ts';
import { Hud } from '../src/render/hud/hud.ts';
import { SongProgressPie } from '../src/render/hud/progress.ts';
import { computeLayout } from '../src/render/layout.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import { ShakeTimes } from '../src/render/shakes.ts';
import type { HudState } from '../src/render/types.ts';
import { JudgementSprite } from '../src/render/views/judgement-sprite.ts';

/** The part of a render context a judgement sprite reads. */
function judgementContext(hideHit300: boolean): { context: RenderContext; layer: Container } {
  const layer = new Container();
  const context = {
    hideHit300,
    layers: { judgements: layer },
    textures: { animation: () => [Texture.WHITE], frameDuration: () => 16 },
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
    frameDuration: () => 1000,
    font: () => new Map([...'0123456789x.%,'].map((glyph) => [glyph, Texture.WHITE])),
  } as unknown as SkinTextures;
  const skin = { textures, ini: defaultSkinIni() };
  const state: HudState = {
    score: 1000,
    combo: 12,
    accuracy: 1,
    client: 'lazer',
    health: 1,
    showSkip: true,
    countdown: { remainingSeconds: 3, progress: 0.5, alpha: 1 },
    songProgress: { progress: 0.5, intro: false },
    keys: { ...NO_KEYS, labels: ['K1', 'K2'], down: [true, false], counts: [3, 2] },
    hitError: { unstableRate: 80, marks: [{ offset: 10, result: 300, fade: 0.5 }], average: 0 },
    judgements: { count300: 4, count100: 1, count50: 0, countMiss: 0 },
  };
  const frame = { frame: computeLayout(1920, 1080), resolution: 1 };
  /** The ids of the elements of the default layout the HUD draws. */
  const HUD_IDS = BUILTIN_ELEMENTS.filter((element) => element.type !== 'playfield').map(
    (element) => element.id,
  );
  const windows = { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 };

  it('hides one element and leaves the others alone', () => {
    const hud = new Hud(textures, skin.ini, windows);
    hud.layout(frame);
    for (const id of HUD_IDS) hud.setVisible(id, true);
    hud.update(state, 1000);
    const shown = () => hud.container.children.map((holder) => holder.children[0]!.visible);
    expect(shown().every(Boolean)).toBe(true);
    for (const id of HUD_IDS) {
      hud.setVisible(id, false);
      hud.update(state, 1016);
      // The pie has two parts: its fill under the health bar and its frame over it.
      expect(shown().filter((visible) => !visible)).toHaveLength(id === 'skinProgress' ? 2 : 1);
      hud.setVisible(id, true);
      hud.update(state, 1032);
      expect(shown().every(Boolean)).toBe(true);
    }
  });

  it('stacks the elements in stable’s order, the health bar between the pie’s fill and frame', () => {
    const hud = new Hud(textures, skin.ini, windows);
    hud.layout(frame);
    for (const id of HUD_IDS) hud.setVisible(id, true);
    hud.update(state, 1000);
    // Which element each child of the container (bottom to top) belongs to.
    const owners: string[] = hud.container.children.map(() => '');
    for (const id of HUD_IDS) {
      hud.setVisible(id, false);
      hud.container.children.forEach((holder, index) => {
        if (!holder.children[0]!.visible)
          owners[index] = owners[index] ? `${owners[index]},${id}` : id;
      });
      hud.setVisible(id, true);
    }
    expect(owners).toEqual([
      'skinScore',
      'skinAccuracy',
      'skinProgress',
      'skinHealth',
      'skinProgress',
      'skinCombo',
      'skinKeys',
      'skip',
      'countdown',
      'keys',
      'hitError',
      'judgements',
      'score',
      'accuracy',
      'combo',
      'pp',
      'stars',
      'bpm',
      'strainGraph',
      'leaderboard',
      'playerInfo',
      'health',
      'progress',
    ]);
  });

  describe('the combo counter', () => {
    /** The pop-out copy and the number, in the order the counter draws them. */
    function copies(combo: ComboCounter): { pop: Container; number: Container } {
      const [pop, number] = combo.display.children as [Container, Container];
      return { pop, number };
    }
    const counters = (view: Partial<ComboView>): HudState => ({
      ...state,
      counters: { score: 0, combo: { shown: 12, alpha: 1, bump: 1, pop: null, ...view } },
    });

    it('draws the number the view shows and its copy only while the view has one', () => {
      const combo = new ComboCounter(skin);
      combo.layout(frame);
      combo.update(counters({}));
      expect(copies(combo).pop.visible).toBe(false);
      expect(copies(combo).number.alpha).toBe(1);
      combo.update(counters({ shown: 11, pop: { value: 12, alpha: 0.6, scale: 1.56 } }));
      const { pop, number } = copies(combo);
      expect(pop.visible).toBe(true);
      expect(pop.alpha).toBeCloseTo(0.6, 9);
      expect(pop.scale.x).toBeCloseTo(1.28 * 1.56, 9);
      expect(number.scale.x).toBeCloseTo(1.28, 9);
    });

    it('scales the copy about a point 3 pixels in from the number’s, as lazer does', () => {
      const combo = new ComboCounter(skin);
      combo.layout(frame);
      combo.update(counters({ pop: { value: 12, alpha: 0.6, scale: 1 } }));
      const { pop, number } = copies(combo);
      expect(pop.pivot.x - number.pivot.x).toBe(3);
      expect(pop.pivot.y).toBeCloseTo(number.pivot.y, 9);
    });

    it('draws the plain combo with no history', () => {
      const combo = new ComboCounter(skin);
      combo.layout(frame);
      combo.update({ ...state, combo: 13 });
      expect(copies(combo).pop.visible).toBe(false);
      expect(copies(combo).number.alpha).toBe(1);
    });
  });

  it('puts the accuracy and the pie below the score, by the height of its digits', () => {
    const tall = new Map([...'0123456789x.%,'].map((glyph) => [glyph, Texture.WHITE]));
    // A taller 1: a score with a 1 in it is taller than one without.
    const one = new Texture({ source: Texture.WHITE.source, frame: Texture.WHITE.frame.clone() });
    one.frame.height = 3;
    one.updateUvs();
    tall.set('1', one);
    const fonts = { ...textures, font: () => tall } as unknown as SkinTextures;
    const accuracy = new AccuracyCounter({ textures: fonts, ini: skin.ini });
    const pie = new SongProgressPie({ textures: fonts, ini: skin.ini });
    accuracy.layout(frame);
    pie.layout(frame);
    const tops = (score: number) => {
      accuracy.update({ ...state, score });
      pie.update({ ...state, score });
      const [text] = accuracy.display.children;
      const [outline] = pie.display.children;
      return { accuracy: text!.position.y, pie: outline!.position.y };
    };
    const low = tops(0);
    const high = tops(1);
    expect(high.accuracy - low.accuracy).toBeCloseTo((3 - 1) * 0.96);
    expect(high.pie - low.pie).toBeCloseTo((3 - 1) * 0.96);
    expect(tops(0)).toEqual(low);
  });
});
