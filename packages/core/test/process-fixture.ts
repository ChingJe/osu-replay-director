/** Builds small beatmaps for the `processBeatmap` tests. */

import { expect } from 'vitest';
import { parseBeatmap } from '../src/beatmap/parser.ts';
import { processBeatmap } from '../src/objects/process.ts';
import type { ProcessedBeatmap, Slider } from '../src/objects/types.ts';
import type { Vec2 } from '../src/types.ts';

export interface OsuOptions {
  version?: number;
  general?: string[];
  difficulty?: string[];
  events?: string[];
  timingPoints?: string[];
  colours?: string[];
  hitObjects: string[];
}

/** Builds `.osu` text: 120 BPM, SliderMultiplier 1.4, tick rate 1, CS 4, AR 9, OD 8 by default. */
export function osu(options: OsuOptions): string {
  return [
    `osu file format v${options.version ?? 14}`,
    '[General]',
    ...(options.general ?? ['StackLeniency: 0.5']),
    '[Difficulty]',
    ...(options.difficulty ?? [
      'HPDrainRate:6',
      'CircleSize:4',
      'OverallDifficulty:8',
      'ApproachRate:9',
      'SliderMultiplier:1.4',
      'SliderTickRate:1',
    ]),
    '[Events]',
    ...(options.events ?? []),
    '[TimingPoints]',
    ...(options.timingPoints ?? ['0,500,4,1,0,100,1,0']),
    '[Colours]',
    ...(options.colours ?? []),
    '[HitObjects]',
    ...options.hitObjects,
  ].join('\n');
}

export function process(options: OsuOptions): ProcessedBeatmap {
  return processBeatmap(parseBeatmap(osu(options)));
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
