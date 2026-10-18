import { parseBeatmap, processBeatmap } from '@ord/core';
import type { ProcessedBeatmap } from '@ord/core';

/**
 * A small beatmap: 120 BPM, SliderMultiplier 1.4 (0.28 px/ms), tick rate 1 (a
 * tick every 140 px), AR 9 (preempt 600), OD 8, no stacking.
 */
export function makeMap(
  hitObjects: string[],
  extra: { audioLeadIn?: number } = {},
): ProcessedBeatmap {
  const text = [
    'osu file format v14',
    '[General]',
    `AudioLeadIn: ${extra.audioLeadIn ?? 0}`,
    'StackLeniency: 0',
    '[Difficulty]',
    'HPDrainRate:6',
    'CircleSize:4',
    'OverallDifficulty:8',
    'ApproachRate:9',
    'SliderMultiplier:1.4',
    'SliderTickRate:1',
    '[TimingPoints]',
    '0,500,4,1,0,100,1,0',
    '[HitObjects]',
    ...hitObjects,
  ].join('\n');
  return processBeatmap(parseBeatmap(text));
}

/** A circle, a slider with two repeats (three spans, one tick each) and a long spinner. */
export const CIRCLE = '100,100,1000,1,8,0:0:0:0:';
export const SLIDER = '100,200,2000,2,0,L|380:200,3,280,2|8|4|10,0:0|0:0|0:0|0:0,0:0:0:0:';
export const SPINNER = '256,192,6000,12,4,12000,0:0:0:0:';
