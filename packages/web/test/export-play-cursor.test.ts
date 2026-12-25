/** The facts of an export job carry the cursor of its play, for a background that follows it. */
import { describe, expect, it } from 'vitest';
import { parseBeatmap, processBeatmap } from '@ord/core';
import { cursorPathOf } from '@ord/core/edit';
import { osuFile } from '../../../test-support/osu-file.ts';
import { exportPlayFacts } from '../src/export/export-play.ts';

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
        data: { parsed, beatmap: processBeatmap(parsed, { mods: [] }) },
        frames,
        startTime: 0,
      },
      record: { initialHealth: 1, health: [] },
    } as unknown as Parameters<typeof exportPlayFacts>[0];
    expect(exportPlayFacts(played).cursor).toEqual(cursorPathOf(frames as never));
  });
});
