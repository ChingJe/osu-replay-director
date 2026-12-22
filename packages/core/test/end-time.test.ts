import { describe, expect, it } from 'vitest';
import { parseBeatmap } from '../src/beatmap/parser.ts';
import { lastObjectEndTime } from '../src/objects/end-time.ts';
import { processBeatmap } from '../src/objects/process.ts';
import type { OsuFileOptions } from '../../../test-support/osu-file.ts';
import { osu } from './process-fixture.ts';

/** The end `processBeatmap` gives its last object: what `lastObjectEndTime` must reproduce. */
function processedEnd(text: string): number {
  return processBeatmap(parseBeatmap(text, 'stable'), { mods: [] }).hitObjects.reduce(
    (end, object) => Math.max(end, object.endTime),
    0,
  );
}

function expectSameEnd(options: OsuFileOptions): number {
  const text = osu(options);
  const end = lastObjectEndTime(parseBeatmap(text, 'stable'));
  expect(end).toBe(processedEnd(text));
  return end;
}

describe('lastObjectEndTime', () => {
  it('is 0 without objects', () => {
    expect(expectSameEnd({ hitObjects: [] })).toBe(0);
  });

  it('is the time of the last circle and the end of a spinner', () => {
    expect(expectSameEnd({ hitObjects: ['100,100,500,1,0', '200,200,9000,1,0'] })).toBe(9000);
    expect(expectSameEnd({ hitObjects: ['256,192,1000,12,0,4500'] })).toBe(4500);
    // A spinner that ends before it starts ends where it starts.
    expect(expectSameEnd({ hitObjects: ['256,192,1000,12,0,200'] })).toBe(1000);
  });

  it('adds a slider its slides times its length over the velocity', () => {
    // 140 px at 0.28 px/ms is 500 ms a span; 3 slides.
    expect(expectSameEnd({ hitObjects: ['0,0,1000,2,0,L|140:0,3,140'] })).toBe(2500);
  });

  it('follows green lines and later red lines', () => {
    expectSameEnd({
      timingPoints: ['0,500,4,1,0,100,1,0', '800,-50,4,1,0,100,0,0', '1500,400,4,1,0,100,1,0'],
      hitObjects: ['0,0,1000,2,0,L|140:0,2,140', '0,0,2000,2,0,L|140:0,1,140'],
    });
  });

  it('uses the curve own length for a slider without a declared length', () => {
    expectSameEnd({ hitObjects: ['0,0,1000,2,0,L|140:0,1,0'] });
    expectSameEnd({ hitObjects: ['0,0,1000,2,0,B|100:100|200:0,2,0'] });
  });

  it('does not take the declared length of a path that is shorter', () => {
    // The head and the only control point coincide: the path has no direction to be extended
    // along, so it stays at length 0 and the slider ends at once.
    const end = expectSameEnd({ hitObjects: ['0,0,1000,2,0,L|0:0,4,5000'] });
    expect(end).toBe(1000);
  });

  it('looks past a slider whose declared length is long but whose path is short', () => {
    // The first slider has the highest bound (huge declared length) but ends at its start; the
    // slider after it really is last.
    const end = expectSameEnd({
      hitObjects: ['0,0,1000,2,0,L|0:0,4,50000', '0,0,3000,2,0,L|140:0,1,140'],
    });
    expect(end).toBe(3500);
  });

  it('keeps old formats shifted by 24 ms and their coordinates whole', () => {
    expectSameEnd({
      formatVersion: 4,
      hitObjects: ['10,10,1000,2,0,L|150.7:10,2,140', '0,0,3000,12,0,5000'],
    });
    expectSameEnd({ formatVersion: 4, hitObjects: ['10,10,1000,2,0,L|150:10,2,140'] });
  });

  it('is exact over many sliders of mixed shapes', () => {
    const hitObjects: string[] = [];
    for (let i = 0; i < 60; i++) {
      const length = 20 + ((i * 37) % 400);
      const slides = 1 + (i % 4);
      const curve = ['L', 'P', 'B', 'C'][i % 4];
      const points =
        curve === 'P' ? '100:80|200:0' : curve === 'L' ? `${length}:0` : '90:90|180:0|250:50';
      hitObjects.push(
        `${(i * 7) % 400},${(i * 13) % 300},${1000 + i * 700},2,0,${curve}|${points},${slides},${length}`,
      );
    }
    expectSameEnd({ hitObjects });
  });
});
