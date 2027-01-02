// The facts of a play say when it is failing, as the storyboard's Pass and Fail layers read it,
// only when those layers hold something and the play's health drops below half: every other
// play's facts read exactly as before.
import { describe, expect, it } from 'vitest';
import { decodeStoryboard, parseBeatmap, processBeatmap, storyboardContents } from '@ord/core';
import { osuFile } from '../../../test-support/osu-file.ts';
import { exportPlayFacts } from '../src/export/export-play.ts';
import type { PlayData } from '../src/playback/load.ts';
import { storyboardFactsOf } from '../src/export/play-facts.ts';

const dataOf = (events: string[]): Pick<PlayData, 'storyboard'> => {
  const storyboard = decodeStoryboard(['[Events]', ...events].join('\n'));
  return {
    storyboard: { storyboard, contents: storyboardContents(storyboard), flashingLights: false },
  } as unknown as Pick<PlayData, 'storyboard'>;
};

const record = {
  initialHealth: 1,
  health: [
    { time: 1000, value: 0.4 },
    { time: 2000, value: 0.9 },
  ],
};

describe('storyboardFactsOf', () => {
  it('carries the failing stretches when the Fail layer holds pictures', () => {
    const facts = storyboardFactsOf(
      dataOf(['Sprite,Fail,Centre,"a.png",0,0', ' F,0,0,1000,1']),
      record,
    );
    expect(facts.storyboardFailing).toEqual([{ start: 1000, end: 2000 }]);
  });

  it('leaves them out without Pass or Fail content, or without the record', () => {
    const plain = dataOf(['Sprite,Foreground,Centre,"a.png",0,0', ' F,0,0,1000,1']);
    expect('storyboardFailing' in storyboardFactsOf(plain, record)).toBe(false);
    const fail = dataOf(['Sprite,Fail,Centre,"a.png",0,0', ' F,0,0,1000,1']);
    expect('storyboardFailing' in storyboardFactsOf(fail)).toBe(false);
  });

  it("reaches a command line job's facts from the loaded play's record", () => {
    const parsed = parseBeatmap(
      osuFile({ timingPoints: ['0,500,4,1,0,70,1,0'], hitObjects: ['100,100,9000,1,0,0:0:0:0:'] }),
      'stable',
    );
    const played = {
      extent: { start: 0, end: 10_000, failTime: null, clockRate: 1 },
      play: {
        data: {
          parsed,
          beatmap: processBeatmap(parsed, { mods: [] }),
          manifest: {},
          ...dataOf(['Sprite,Pass,Centre,"a.png",0,0', ' F,0,0,1000,1']),
        },
        frames: [],
        startTime: 0,
      },
      record,
    } as unknown as Parameters<typeof exportPlayFacts>[0];
    expect(exportPlayFacts(played).storyboardFailing).toEqual([{ start: 1000, end: 2000 }]);
  });
});
