/** Builds small beatmaps for the `processBeatmap` tests. */

import { expect } from 'vitest';
import { parseBeatmap } from '../src/beatmap/parser.ts';
import { processBeatmap } from '../src/objects/process.ts';
import type { ProcessedBeatmap, Slider } from '../src/objects/types.ts';
import type { Vec2 } from '../src/types.ts';
import { osuFile } from '../../../test-support/osu-file.ts';
import type { OsuFileOptions } from '../../../test-support/osu-file.ts';

/** `.osu` options as the shared builder takes them; `general` defaults to `StackLeniency: 0.5` here. */
export type OsuOptions = OsuFileOptions;

/** Builds `.osu` text: 120 BPM, SliderMultiplier 1.4, tick rate 1, CS 4, AR 9, OD 8 by default. */
export function osu(options: OsuOptions): string {
  return osuFile({ general: ['StackLeniency: 0.5'], colours: [], ...options });
}

export function process(options: OsuOptions): ProcessedBeatmap {
  return processBeatmap(parseBeatmap(osu(options), 'stable'));
}

export function sliderAt(beatmap: ProcessedBeatmap, index: number): Slider {
  const object = beatmap.hitObjects[index]!;
  if (object.kind !== 'slider') throw new Error(`Object ${index} is a ${object.kind}`);
  return object;
}

export function expectPoint(actual: Vec2, x: number, y: number, digits = 6): void {
  expect(actual.x).toBeCloseTo(x, digits);
  expect(actual.y).toBeCloseTo(y, digits);
}
