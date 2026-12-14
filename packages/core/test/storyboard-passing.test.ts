// The play's state as a storyboard's Pass and Fail layers read it. Expected values follow
// osu!lazer's `DrawableStoryboard`: `passing = health >= 0.5`, and a layer is shown while
// `passing ? VisibleWhenPassing : VisibleWhenFailing` (Pass: true/false, Fail: false/true, every
// other layer true/true). A layer that is not shown plays none of its samples.
import { describe, expect, it } from 'vitest';
import { decodeStoryboard } from '../src/storyboard/decode.ts';
import { playedSamples, storyboardContents } from '../src/storyboard/parts.ts';
import {
  failingSpans,
  layerShown,
  passingAt,
  storyboardFailingSpans,
} from '../src/storyboard/passing.ts';

const osu = (events: string[]): string => `osu file format v14\n\n[Events]\n${events.join('\n')}\n`;
const health = (...entries: [number, number][]) =>
  entries.map(([time, value]) => ({ time, value }));

describe('failingSpans', () => {
  it('fails from the sample below half to the next at half or more (exactly half passes)', () => {
    const spans = failingSpans(
      health([100, 0.6], [200, 0.49], [300, 0.3], [400, 0.5], [500, 0.2]),
      1,
    );
    expect(spans).toEqual([
      { start: 200, end: 400 },
      { start: 500, end: null },
    ]);
  });

  it('starts failing before the first sample when the health starts below half', () => {
    expect(failingSpans(health([300, 0.8]), 0.2)).toEqual([{ start: null, end: 300 }]);
  });

  it('never fails at half or more', () => {
    expect(failingSpans(health([100, 0.5], [200, 1]), 1)).toEqual([]);
  });
});

describe('passingAt', () => {
  const spans = [
    { start: 200, end: 400 },
    { start: 500, end: null },
  ];

  it('is false inside a span (start included, end not) and true elsewhere', () => {
    expect([199, 200, 399, 400, 499, 500, 1e9].map((time) => passingAt(spans, time))).toEqual([
      true,
      false,
      false,
      true,
      true,
      false,
      false,
    ]);
  });

  it('passes throughout without spans', () => {
    expect(passingAt(undefined, 300)).toBe(true);
  });
});

describe('layerShown', () => {
  it('shows Pass only while passing, Fail only while failing, the rest always', () => {
    expect([true, false].map((passing) => layerShown('Pass', passing))).toEqual([true, false]);
    expect([true, false].map((passing) => layerShown('Fail', passing))).toEqual([false, true]);
    for (const name of ['Background', 'Foreground', 'Overlay', '3']) {
      expect(
        [true, false].map((passing) => layerShown(name, passing)),
        name,
      ).toEqual([true, true]);
    }
  });
});

describe('storyboardFailingSpans', () => {
  const failing = health([200, 0.3], [400, 0.7]);

  it('gives the spans when the Pass or Fail layer holds something', () => {
    for (const layer of ['Pass', 'Fail']) {
      const storyboard = decodeStoryboard(
        osu([`Sprite,${layer},Centre,"a.png",0,0`, ' F,0,0,1000,1']),
      );
      expect(storyboardFailingSpans(storyboard, failing, 1), layer).toEqual([
        { start: 200, end: 400 },
      ]);
    }
  });

  it('gives nothing when those layers are empty, or the play never fails', () => {
    const plain = decodeStoryboard(osu(['Sprite,Foreground,Centre,"a.png",0,0', ' F,0,0,1000,1']));
    expect(storyboardFailingSpans(plain, failing, 1)).toBeUndefined();
    const pass = decodeStoryboard(osu(['Sprite,Pass,Centre,"a.png",0,0', ' F,0,0,1000,1']));
    expect(storyboardFailingSpans(pass, health([200, 0.9]), 1)).toBeUndefined();
  });
});

describe('playedSamples', () => {
  const contents = storyboardContents(
    decodeStoryboard(
      osu([
        // Layer numbers as osu! writes them: 1 Fail, 2 Pass, 3 Foreground.
        'Sample,100,2,"pass-a.wav",100',
        'Sample,100,1,"fail-a.wav",100',
        'Sample,300,2,"pass-b.wav",100',
        'Sample,300,1,"fail-b.wav",100',
        'Sample,300,3,"fg.wav",100',
      ]),
    ),
  );
  const paths = (failing?: { start: number | null; end: number | null }[]) =>
    playedSamples(contents, failing).map((sample) => sample.path);

  it('plays the Pass layer and not the Fail layer when the play passes throughout', () => {
    expect(paths()).toEqual(['pass-a.wav', 'pass-b.wav', 'fg.wav']);
  });

  it('plays the Fail layer in place of the Pass layer while failing', () => {
    expect(paths([{ start: 200, end: 400 }])).toEqual(['pass-a.wav', 'fail-b.wav', 'fg.wav']);
  });
});
