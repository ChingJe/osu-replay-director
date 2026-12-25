import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_SLIDER_POINTS, createRules, parseBeatmap, parseSkinIni } from '@ord/core';
import { osuFile } from '../../../test-support/osu-file.ts';
import { PlayLoadError, loadPlayData, playableBeatmap } from '../src/playback/load.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the beatmap of a play', () => {
  it('is refused with the reason when its sliders have too many points', () => {
    const points = Array.from({ length: MAX_SLIDER_POINTS / 100 + 1 }, (_, i) => `${i % 2}:1`);
    const slider = `0,0,1000,2,0,C|${points.join('|')},1`;
    const large = parseBeatmap(osuFile({ hitObjects: [slider] }), 'stable');
    expect(() => playableBeatmap(large, [])).toThrow(
      new PlayLoadError(
        'This beatmap is too large to be played: its sliders have more than 2,000,000 points.',
      ),
    );
    const small = parseBeatmap(osuFile({ hitObjects: ['0,0,1000,2,0,L|100:0,1'] }), 'stable');
    expect(playableBeatmap(small, []).hitObjects).toHaveLength(1);
  });

  it('is read as the client whose rules judge the play reads it', async () => {
    const osu = osuFile({
      timingPoints: ['0,500,4,1,0,100,1,0', '3000,-50,-1,1,0,100,0,0'],
      hitObjects: ['0,0,4000,2,0,L|450:0,1,440', '100,100,9000,2,0,L|131073:100,1,100'],
    });
    const manifest = { id: 'imported:1', files: { 'map.osu': 'map.osu' }, ini: parseSkinIni('') };
    vi.stubGlobal('window', {
      ord: { invoke: () => Promise.resolve({ ok: true, value: manifest }) },
    });
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(osu)));
    const load = (client: 'stable' | 'lazer') =>
      loadPlayData(
        { setId: 'imported:1', filename: 'map.osu', skinId: 'imported:2' },
        createRules({ client }),
        { ignoreBeatmapSkin: true },
      );
    // Of 440 px, with a tick every 280 px, or every 140 px without the green line.
    const stable = await load('stable');
    expect(stable.beatmap.hitObjects).toHaveLength(2);
    expect(stable.beatmap.hitObjects[0]).toMatchObject({ tickDistance: 280 });
    const lazer = await load('lazer');
    expect(lazer.beatmap.hitObjects).toHaveLength(1);
    expect(lazer.beatmap.hitObjects[0]).toMatchObject({ tickDistance: 140 });
  });
});
