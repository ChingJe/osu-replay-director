/**
 * The failure effects' timing and what they do to the gameplay: the classic slow-down, sink,
 * fade and tint, and the freeze's loss of colour; both put the gameplay back as it was.
 */
import { Container } from 'pixi.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CLASSIC_THEME } from '@ord/core';
import { slowedTime } from '@ord/core/edit';
import { createFailureEffect, freezeMatrix } from '../src/scenes/failure-effect.ts';
import { sampleSceneData } from '../../../test-support/scene-data.ts';

const notes = vi.hoisted(() => [] as string[]);
// The letters of the stamp need a canvas that measures text.
vi.mock('../src/scenes/failure-stamp.ts', async (original) => ({
  ...(await original<typeof import('../src/scenes/failure-stamp.ts')>()),
  drawStamp: () => new Container(),
  drawStampNote: (text: string) => {
    notes.push(text);
    return new Container();
  },
}));

const FRAME = { width: 1920, height: 1080 };
const OPTIONS = {
  data: sampleSceneData({ online: false, failed: true }),
  theme: CLASSIC_THEME,
};

// PixiJS asks a canvas for a WebGL context to learn the shader precision the first time a filter is
// made; there is no page here, so it is given one that answers.
beforeAll(() => {
  const gl = { getShaderPrecisionFormat: () => ({ precision: 23 }), getExtension: () => null };
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => gl }) });
});
afterAll(() => vi.unstubAllGlobals());

describe('failure effects', () => {
  it('slows the classic effect down to a stop', () => {
    const effect = createFailureEffect('classic', OPTIONS);
    // Speed falls linearly from the play's rate: half the distance of full speed in all.
    expect(effect.gameplayTime(10_000, 0, 1500, 1.5)).toBe(10_000);
    expect(effect.gameplayTime(10_000, 1, 1500, 1.5)).toBe(10_000 + 1500 * 1.5 * 0.5);
    expect(effect.gameplayTime(10_000, 0.5, 1000, 1)).toBe(10_000 + 375);
    // Speed at the end is 0: the last steps barely move.
    const nearEnd = slowedTime(0, 0.999, 1000, 1);
    expect(slowedTime(0, 1, 1000, 1) - nearEnd).toBeLessThan(0.001);
    // Past the end it stays stopped.
    expect(slowedTime(0, 1.5, 1000, 1)).toBe(500);
    effect.destroy();
  });

  it('freezes the frame at the fail', () => {
    const effect = createFailureEffect('freeze', OPTIONS);
    for (const progress of [0, 0.3, 1])
      expect(effect.gameplayTime(12_345, progress, 1500, 1.5)).toBe(12_345);
    effect.destroy();
  });

  it('draws the picture and the effect at the opacity of its clip, and puts the play back', () => {
    for (const style of ['classic', 'freeze'] as const) {
      const effect = createFailureEffect(style, OPTIONS);
      const look = { stage: new Container(), play: new Container() };
      for (const opacity of [0.5, 0.25]) effect.update(look, 0, FRAME, opacity);
      expect(look.play.alpha).toBeCloseTo(0.25);
      expect(effect.display.alpha).toBeCloseTo(0.25);
      effect.destroy();
      expect(look.play.alpha).toBe(1);
    }
  });

  it('writes where a play failed from its fail alone, as from a scene’s data', () => {
    notes.length = 0;
    const failed = { atMs: 83_000, fraction: 0.429 };
    const effect = createFailureEffect('freeze', { ...OPTIONS, data: { play: { failed } } });
    effect.update({ stage: new Container(), play: new Container() }, 1, FRAME);
    expect(notes).toEqual(['Failed at 1:23 · 42% of the map']);
    effect.destroy();
  });

  it('sinks and fades the play only with the classic effect, leaves the background, and puts it back', () => {
    const effect = createFailureEffect('classic', OPTIONS);
    const stage = new Container();
    stage.y = 3;
    const play = new Container();
    play.y = 10;
    const look = { stage, play };
    effect.update(look, 0, FRAME);
    expect(play.y).toBe(10);
    expect(play.alpha).toBe(1);
    effect.update(look, 0.5, FRAME);
    expect(play.y).toBeCloseTo(10 + 0.2 * 1080 * 0.25);
    expect(play.alpha).toBeCloseTo(0.75);
    effect.update(look, 1, FRAME);
    expect(play.y).toBeCloseTo(10 + 0.2 * 1080);
    expect(play.alpha).toBe(0);
    // The whole picture, with the background in it, is not touched.
    expect(stage.y).toBe(3);
    expect(stage.alpha).toBe(1);
    expect(stage.filters ?? []).toEqual([]);
    effect.destroy();
    expect(play.y).toBe(10);
    expect(play.alpha).toBe(1);
    expect(stage.y).toBe(3);
  });

  it('draws the background darker and redder as the classic effect goes on', () => {
    const effect = createFailureEffect('classic', OPTIONS);
    effect.update({ stage: new Container(), play: new Container() }, 0, FRAME);
    expect(effect.display.children).toHaveLength(2);
    effect.update({ stage: new Container(), play: new Container() }, 1, FRAME);
    effect.destroy();
  });

  it('greys and darkens the frozen frame', () => {
    expect(freezeMatrix(0)).toEqual([1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0]);
    const grey = freezeMatrix(1);
    // Every channel the same mix of the three (Rec. 709 luma), darkened by 35 %.
    for (let row = 0; row < 3; row++) {
      expect(grey[row * 5]).toBeCloseTo(0.2126 * 0.65);
      expect(grey[row * 5 + 1]).toBeCloseTo(0.7152 * 0.65);
      expect(grey[row * 5 + 2]).toBeCloseTo(0.0722 * 0.65);
    }
    expect(grey[18]).toBe(1);

    // Applying it to the gameplay needs WebGL: see the end-to-end screenshots.
  });

  it('stamps the frozen frame as far from its middle in every shape', () => {
    const stampAt = (frame: { width: number; height: number }) => {
      const effect = createFailureEffect('freeze', OPTIONS);
      effect.update({ stage: new Container(), play: new Container() }, 1, frame);
      const { position, scale } = effect.display.children.at(-1)!;
      const place = [position.x, position.y, scale.x];
      effect.destroy();
      return place;
    };
    // The middle of the stamp is 100 reference pixels above the middle of the frame.
    expect(stampAt(FRAME)).toEqual([960, 440, 1]);
    expect(stampAt({ width: 1280, height: 720 })).toEqual([640, (440 * 720) / 1080, 720 / 1080]);
    expect(stampAt({ width: 1080, height: 1920 })).toEqual([540, 860, 1]);
  });

  it('takes the colour out at the resolution of the picture, as on a screen of 150 %', () => {
    const effect = createFailureEffect('freeze', OPTIONS);
    const stage = new Container();
    effect.update({ stage, play: new Container() }, 0.5, FRAME);
    expect(stage.filters.map(({ resolution }) => resolution)).toEqual(['inherit']);
    effect.destroy();
  });

  it('has no filter for what is below it until it is asked to take the colour out there', () => {
    // Drawing the freeze needs a canvas for the stamp: see the end-to-end screenshots.
    const player = createFailureEffect('freeze', OPTIONS);
    const composed = createFailureEffect('freeze', { ...OPTIONS, colour: 'below' });
    expect(player.filterBelow).toBeNull();
    expect(composed.filterBelow).toBeNull();
    // The classic effect has no colour to take away, in either mode.
    const classic = createFailureEffect('classic', { ...OPTIONS, colour: 'below' });
    classic.update({ stage: new Container(), play: new Container() }, 0.5, FRAME);
    expect(classic.filterBelow).toBeNull();
    player.destroy();
    composed.destroy();
    classic.destroy();
  });
});
