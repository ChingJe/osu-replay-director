/**
 * What an export takes of a loaded play: the cursor among its facts, for a background that
 * follows it, and its score out of a million.
 */
import { describe, expect, it, vi } from 'vitest';
import { createRules, parseBeatmap, processBeatmap } from '@ord/core';
import type { GameFrame } from '@ord/core';
import { cursorPathOf } from '@ord/core/edit';
import { osuFile } from '../../../test-support/osu-file.ts';
import { exportPlayFacts, loadExportPlay } from '../src/export/export-play.ts';

const fakes = vi.hoisted(() => ({ rules: null as unknown, frames: [] as unknown[] }));

vi.mock('../src/ipc.ts', () => ({ call: async () => [{ id: 'lazer:fake' }] }));
vi.mock('../src/playback/load.ts', () => ({
  loadPlayData: async (_target: unknown, _rules: unknown, _look: unknown, data: unknown) => data,
}));
vi.mock('../src/playback/replay-source.ts', () => ({
  loadReplay: async () => ({}),
  replayRules: () => fakes.rules,
}));
vi.mock('../src/playback/playback-setup.ts', async (original) => ({
  ...(await original<typeof import('../src/playback/playback-setup.ts')>()),
  playFrames: () => ({ frames: fakes.frames, keyFrames: [] }),
}));

describe('exportPlayFacts', () => {
  it('has the cursor of the frames the play was run with', () => {
    const parsed = parseBeatmap(
      osuFile({ timingPoints: ['0,500,4,1,0,70,1,0'], hitObjects: ['100,100,9000,1,0,0:0:0:0:'] }),
      'stable',
    );
    const frames = [
      { time: 0, position: { x: 20, y: 100 }, keys: [] },
      { time: 1000, position: { x: 500, y: 300 }, keys: [] },
    ];
    const played = {
      extent: { start: 0, end: 10_000, failTime: null, clockRate: 1 },
      play: {
        data: { parsed, beatmap: processBeatmap(parsed, { mods: [] }), manifest: {} },
        frames,
        startTime: 0,
      },
      record: { initialHealth: 1, health: [] },
    } as unknown as Parameters<typeof exportPlayFacts>[0];
    expect(exportPlayFacts(played).cursor).toEqual(cursorPathOf(frames as never));
  });
});

describe('loadExportPlay', () => {
  it('counts the score out of a million by the rules the play was run by', async () => {
    const rules = createRules({ client: 'lazer', mods: [{ acronym: 'HD' }] });
    const parsed = parseBeatmap(
      osuFile({ timingPoints: ['0,500,4,1,0,70,1,0'], hitObjects: ['100,100,9000,1,0,0:0:0:0:'] }),
      'lazer',
    );
    const frame = (time: number, keys: GameFrame['keys']) => ({
      time,
      position: { x: 100, y: 100 },
      keys,
    });
    fakes.rules = rules;
    fakes.frames = [frame(0, []), frame(9000, ['left']), frame(9010, [])];
    const job = {
      source: { kind: 'replay', replayId: 'lazer:fake', beatmap: { md5: '' }, skipIntro: false },
      look: { skinId: 'builtin:clean' },
    } as unknown as Parameters<typeof loadExportPlay>[0];
    const beatmap = processBeatmap(parsed, { mods: rules.mods });
    const loaded = await loadExportPlay(job, {
      target: { setId: 'set', filename: 'map.osu' },
      play: { data: { parsed, beatmap } as never },
    });
    // The one circle hit: a million for Hidden’s 1.04, and no Classic.
    expect(loaded.standardisedScores().at(-1)!.value).toBe(1_040_000);
  });
});
