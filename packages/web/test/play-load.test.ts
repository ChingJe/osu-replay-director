import { describe, expect, it } from 'vitest';
import { MAX_SLIDER_POINTS, parseBeatmap } from '@ord/core';
import { osuFile } from '../../../test-support/osu-file.ts';
import { PlayLoadError, playableBeatmap } from '../src/playback/load.ts';

describe('the beatmap of a play', () => {
  it('is refused with the reason when its sliders have too many points', () => {
    const points = Array.from({ length: MAX_SLIDER_POINTS + 1 }, (_, i) => `${i % 2}:1`);
    const slider = `0,0,1000,2,0,L|${points.join('|')},1`;
    const large = parseBeatmap(osuFile({ hitObjects: [slider] }));
    expect(() => playableBeatmap(large, [])).toThrow(
      new PlayLoadError(
        'This beatmap is too large to be played: its sliders have more than 2,000,000 points.',
      ),
    );
    const small = parseBeatmap(osuFile({ hitObjects: ['0,0,1000,2,0,L|100:0,1'] }));
    expect(playableBeatmap(small, []).hitObjects).toHaveLength(1);
  });
});
