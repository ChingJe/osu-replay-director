/** The length the picker shows for other mods is what applying them gives, by the same fit. */
import { describe, expect, it } from 'vitest';
import { parseBeatmap, processBeatmap } from '@ord/core';
import type { AppliedMod } from '@ord/core';
import {
  buildEditTimeline,
  DEFAULT_TIMELINE_RULES,
  fitTimelineToPlay,
  timelineEnd,
  onePlay,
} from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { builtinSceneChoices } from '@ord/core';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { osuFile } from '../../../test-support/osu-file.ts';
import { playFactsOf } from '../src/export/play-facts.ts';
import { AutoModsVideo } from '../src/play/auto-mods-video.ts';
import { autoRules } from '../src/playback/auto-play.ts';
import type { PlayData } from '../src/playback/load.ts';
import { playRange } from '../src/playback/playback-setup.ts';

const MAP = osuFile({
  difficulty: { HPDrainRate: 5, CircleSize: 4, OverallDifficulty: 8, ApproachRate: 9 },
  timingPoints: ['0,500,4,1,0,70,1,0'],
  hitObjects: [
    '100,100,3000,1,0,0:0:0:0:',
    '200,100,6000,1,0,0:0:0:0:',
    '100,200,20000,2,0,L|300:200,1,100',
    '256,192,60000,1,0,0:0:0:0:',
  ],
});
const PARSED = parseBeatmap(MAP, 'stable');

function dataFor(mods: readonly AppliedMod[]): PlayData {
  return {
    parsed: PARSED,
    beatmap: processBeatmap(PARSED, { mods }),
    manifest: {},
  } as unknown as PlayData;
}

/** The project's time line for the play of `mods`, as the player makes it. */
function timelineFor(mods: readonly AppliedMod[]): EditTimeline {
  const data = dataFor(mods);
  const rules = autoRules(mods);
  const { startTime } = playRange(data, rules);
  const facts = playFactsOf({ data, rules, startTime, songLength: 90_000 }, false, null);
  return buildEditTimeline({
    cards: builtinSceneChoices(),
    rules: DEFAULT_TIMELINE_RULES,
    tracks: DEFAULT_PRESET_TRACKS,
    facts,
  });
}

/** What applying `mods` to a time line made for none gives, worked out without the dry run's help. */
function appliedLength(timeline: EditTimeline, mods: readonly AppliedMod[]): number {
  const data = dataFor(mods);
  const rules = autoRules(mods);
  const { startTime } = playRange(data, rules);
  const facts = playFactsOf({ data, rules, startTime, songLength: 90_000 }, false, null);
  return timelineEnd(fitTimelineToPlay(timeline, onePlay(facts)));
}

const CASES: readonly (readonly AppliedMod[])[] = [
  [{ acronym: 'HD' }],
  [{ acronym: 'HR' }],
  [{ acronym: 'DT', settings: { speed_change: 1.3 } }],
  [{ acronym: 'HR' }, { acronym: 'DT' }],
  [{ acronym: 'HT', settings: { speed_change: 0.6 } }],
  [{ acronym: 'NC' }, { acronym: 'EZ' }],
];

describe('the length of the video under other mods', () => {
  const timeline = timelineFor([]);
  const video = new AutoModsVideo({
    data: dataFor([]),
    songLength: 90_000,
    skipIntro: () => false,
    timeline: () => timeline,
  });

  it('is the length of the time line now for the mods it has', () => {
    expect(video.lengthWith([])).toBe(timelineEnd(timeline));
    expect(video.currentMs()).toBe(timelineEnd(timeline));
  });

  for (const mods of CASES) {
    it(`is what applying ${JSON.stringify(mods)} gives`, () => {
      expect(video.lengthWith(mods)).toBe(appliedLength(timeline, mods));
    });
  }

  it('is the same asked again and in another order of the asks', () => {
    const fresh = new AutoModsVideo({
      data: dataFor([]),
      songLength: 90_000,
      skipIntro: () => false,
      timeline: () => timeline,
    });
    for (const mods of [...CASES].reverse()) {
      expect(fresh.lengthWith(mods)).toBe(video.lengthWith(mods));
    }
  });

  it('is shorter for a faster play and longer for a slower one', () => {
    const base = video.lengthWith([])!;
    expect(video.lengthWith([{ acronym: 'DT' }])!).toBeLessThan(base);
    expect(video.lengthWith([{ acronym: 'HT' }])!).toBeGreaterThan(base);
  });

  it('knows nothing before the project has a time line', () => {
    const none = new AutoModsVideo({
      data: dataFor([]),
      songLength: null,
      skipIntro: () => false,
      timeline: () => null,
    });
    expect(none.lengthWith([{ acronym: 'DT' }])).toBeNull();
    expect(none.currentMs()).toBeNull();
  });
});
