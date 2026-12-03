import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { builtinSceneChoices } from '@ord/core';
import { describe, expect, it } from 'vitest';
import { PLAY_TAIL_MS, skipTargetTime } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, buildEditTimeline } from '@ord/core/edit';
import { playExtent, playStartTime, playbackStart } from '../src/playback/start-time.ts';
import { makeMap } from './play-helpers.ts';

// AR 9 in the helper map: a preempt of 600 ms, so the skip target is two
// seconds before the first object.
const late = makeMap(['100,100,10000,1,0,0:0:0:0:']);
const early = makeMap(['100,100,1000,1,0,0:0:0:0:']);

describe('the start time of a play', () => {
  it('is 0 when the first object comes late and there is no lead-in', () => {
    expect(Object.is(playStartTime(late, 0), 0)).toBe(true);
  });

  it('starts AudioLeadIn before the audio', () => {
    expect(playStartTime(late, 1500)).toBe(-1500);
  });

  it('starts two seconds before an early first object', () => {
    expect(playStartTime(early, 0)).toBe(-1000);
    // The earlier of the two wins.
    expect(playStartTime(early, 2500)).toBe(-2500);
    expect(playStartTime(early, 500)).toBe(-1000);
  });

  it('ignores a negative or invalid lead-in', () => {
    expect(playStartTime(late, -300)).toBe(0);
    expect(playStartTime(late, Number.NaN)).toBe(0);
  });
});

describe('where a playback starts from the beginning', () => {
  it('is the skip target with the intro skipped, when there is an intro', () => {
    const start = playStartTime(late, 0);
    expect(skipTargetTime(late)).toBe(8000);
    expect(playbackStart(start, skipTargetTime(late), true)).toBe(8000);
    expect(playbackStart(start, skipTargetTime(late), false)).toBe(start);
  });

  it('is the start when there is nothing to skip', () => {
    const start = playStartTime(early, 0);
    expect(skipTargetTime(early)).toBe(start);
    expect(playbackStart(start, skipTargetTime(early), true)).toBe(start);
    expect(playbackStart(0, null, true)).toBe(0);
  });

  it("starts an export's gameplay after the skipped intro", () => {
    const start = playbackStart(playStartTime(late, 0), skipTargetTime(late), true);
    const play = playExtent(start, 10_000, null, 1);
    expect(play).toEqual({ start: 8000, end: 10_000 + PLAY_TAIL_MS, failTime: null, clockRate: 1 });
    const timeline = buildEditTimeline({
      cards: builtinSceneChoices(),
      rules: DEFAULT_TIMELINE_RULES,
      tracks: DEFAULT_PRESET_TRACKS,
      facts: { play, previewTime: -1, songLength: 60_000, appears: {} },
    });
    const gameplay = timeline.video.find((track) => track.id === 'playfield')!.clips;
    expect(gameplay).toEqual([expect.objectContaining({ inPoint: 8000, outPoint: play.end })]);
    // The intro cards still come before it.
    expect(timeline.video.find((track) => track.id === 'cards')!.clips[0]).toMatchObject({
      kind: 'scene',
      scene: 'playerCard',
    });
  });
});
