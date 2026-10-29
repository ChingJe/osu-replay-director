/**
 * The failure effects' timing and what they do to the gameplay: the classic slow-down, sink,
 * fade and tint, and the freeze's loss of colour; both put the gameplay back as it was.
 */
import { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { CLASSIC_THEME, builtinSceneTemplate } from '@ord/core';
import { createFailureEffect, freezeMatrix, slowedTime } from '../src/scenes/failure-effect.ts';
import { sampleSceneData } from '../../../test-support/scene-data.ts';

const FRAME = { width: 1920, height: 1080 };
const OPTIONS = {
  data: sampleSceneData({ online: false, failed: true }),
  card: builtinSceneTemplate('failCard', { failureStyle: 'freeze', align: 'center' }),
  theme: CLASSIC_THEME,
};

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

  it('sinks and fades the playfield with the classic effect, and puts it back', () => {
    const effect = createFailureEffect('classic', OPTIONS);
    const gameplay = new Container();
    gameplay.y = 10;
    effect.update(gameplay, 0, FRAME);
    expect(gameplay.y).toBe(10);
    expect(gameplay.alpha).toBe(1);
    effect.update(gameplay, 0.5, FRAME);
    expect(gameplay.y).toBeCloseTo(10 + 0.2 * 1080 * 0.25);
    expect(gameplay.alpha).toBeCloseTo(0.75);
    effect.update(gameplay, 1, FRAME);
    expect(gameplay.y).toBeCloseTo(10 + 0.2 * 1080);
    expect(gameplay.alpha).toBe(0);
    effect.destroy();
    expect(gameplay.y).toBe(10);
    expect(gameplay.alpha).toBe(1);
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
});
