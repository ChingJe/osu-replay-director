import { Container, Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { NO_KEYS, defaultSkinIni } from '@ord/core';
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
import { hudLookOf } from './hud-look.ts';
import { newTimeline } from './project-fixtures.ts';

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
    sprite.attach(0);
    const shown = layer.children[0]!;
    sprite.update(1050, { result: 300, judgedTime: 1000 }, 0, 0, 1);
    expect(shown.visible).toBe(false);
    sprite.update(1050, { result: 100, judgedTime: 1000 }, 0, 0, 1);
    expect(shown.visible).toBe(true);
  });

  it('shows the 300s when asked to', () => {
    const { context, layer } = judgementContext(false);
    const sprite = new JudgementSprite(context);
    sprite.attach(0);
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
  const windows = { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 };

  it('stacks the looks in stable’s order, the health bar between the pie’s fill and frame', () => {
    const look = hudLookOf(newTimeline());
    const looks = look.looks!;
    // Every look in a box of its own, so that a holder's place says which look it belongs to.
    const shown = look.shown!(0)!;
    const boxes = new Map(
      looks.map((entry, i) => [
        (entry as { look: string }).look,
        { x: 50, y: 100 + 30 * i, width: 100, height: 20 },
      ]),
    );
    const placed = new Map(
      [...shown].map(([id, clip]) => [
        id,
        { ...clip, placement: { ...clip.placement, rect: boxes.get(clip.look)! } },
      ]),
    );
    const hud = new Hud(textures, skin.ini, windows, { ...look, shown: () => placed });
    hud.layout(frame);
    hud.update(state, 1000);
    const holders = [...hud.stack.under.children, ...hud.stack.over.children];
    const levels = [...new Set(holders.map((holder) => holder.y))].sort((a, b) => a - b);
    expect(levels).toHaveLength(
      new Set(looks.map((entry) => (entry as { look: string }).look)).size,
    );
    // Which look each holder (bottom to top) belongs to.
    // One box for each look: its first part stands for it.
    const unique = looks.filter(
      (entry, at) =>
        looks.findIndex(
          (other) => (other as { look: string }).look === (entry as { look: string }).look,
        ) === at,
    );
    const owners = holders.map((holder) => {
      const look = unique[levels.indexOf(holder.y)]!;
      return `${look.type}:${look.styleId.split('.')[1]}`;
    });
    expect(owners).toEqual([
      'score:skin',
      'accuracy:skin',
      'progress:skin',
      'health:skin',
      'progress:skin',
      'combo:skin',
      'skip:skin',
      'countdown:classic',
      'keys:classic',
      'hitError:game',
      'judgements:classic',
      'pp:classic',
      'leaderboard:classic',
      'playerInfo:classic',
      'progress:classic',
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
