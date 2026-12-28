import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_SLIDER_POINTS, createRules, parseBeatmap, parseSkinIni } from '@ord/core';
import { osuFile } from '../../../test-support/osu-file.ts';
import {
  PlayLoadError,
  loadPlayData,
  loadPlaySkin,
  playableBeatmap,
} from '../src/playback/load.ts';
import type { PlayData } from '../src/playback/load.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([true, false])(
  'the skin of a play says whether the elements of the beatmap were left out: %s',
  async (ignoreBeatmapSkin) => {
    const invoke = (_channel: string, { id }: { id: string }) =>
      Promise.resolve({ ok: true, value: { id, files: {}, ini: parseSkinIni('') } });
    vi.stubGlobal('window', { ord: { invoke } });
    const set = { id: 'imported:1', files: {} };
    const loaded = await loadPlaySkin('imported:2', set, { ignoreBeatmapSkin });
    expect(loaded).toMatchObject({ skinId: 'imported:2', ignoresBeatmapSkin: ignoreBeatmapSkin });
  },
);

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

  it('takes the files of the play beside it, and loads the skin only when it is another', async () => {
    const osu = osuFile({
      timingPoints: ['0,500,4,1,0,100,1,0', '3000,-50,-1,1,0,100,0,0'],
      hitObjects: ['0,0,4000,2,0,L|450:0,1,440'],
    });
    const asked: string[] = [];
    vi.stubGlobal('window', {
      ord: {
        invoke: (channel: string, { id }: { id: string }) => {
          asked.push(`${channel} ${id}`);
          const value = { id, files: { 'map.osu': 'map.osu' }, ini: parseSkinIni('') };
          return Promise.resolve({ ok: true, value });
        },
      },
    });
    const fetched = vi.fn(() => Promise.resolve(new Response(osu)));
    vi.stubGlobal('fetch', fetched);
    const load = (client: 'stable' | 'lazer', skinId: string, ignore: boolean, beside?: PlayData) =>
      loadPlayData(
        { setId: 'imported:1', filename: 'map.osu', skinId },
        createRules({ client }),
        { ignoreBeatmapSkin: ignore },
        beside,
      );
    const first = await load('stable', 'imported:2', true);
    asked.length = 0;
    fetched.mockClear();
    const same = await load('lazer', 'imported:2', true, first);
    expect(asked).toEqual([]);
    expect(same.skin).toBe(first.skin);
    expect(same.manifest).toBe(first.manifest);
    expect(same.storyboard).toBe(first.storyboard);
    // Its own rules read the file.
    expect(first.beatmap.hitObjects[0]).toMatchObject({ tickDistance: 280 });
    expect(same.beatmap.hitObjects[0]).toMatchObject({ tickDistance: 140 });
    expect((await load('stable', 'imported:2', false, first)).skin).not.toBe(first.skin);
    asked.length = 0;
    const other = await load('stable', 'imported:3', true, first);
    expect(other.skinId).toBe('imported:3');
    expect(asked).toContain('library.skinManifest imported:3');
    expect(fetched).not.toHaveBeenCalled();
  });
});
