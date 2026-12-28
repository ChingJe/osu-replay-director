/** The mix of two plays: one song, and the sounds of each play as it has them alone. */
import { describe, expect, it } from 'vitest';
import { PerPlay, audioSchedule, fitTimelineToPlay } from '@ord/core/edit';
import type { AudioClip, EditTimeline } from '@ord/core/edit';
import type { HitSoundInfo } from '@ord/core';
import { failAudio } from '../../core/test/edit-audio-fixtures.ts';
import {
  audioTrack,
  facts,
  gameplay,
  playAudio,
  timeline,
  videoTrack,
} from '../../core/test/edit-fixtures.ts';
import { ofSecond, second, twoPlays } from '../../core/test/two-plays-fixtures.ts';
import { planMix } from '../src/export/audio/mix-plan.ts';
import type { MixPlay, SampleSet } from '../src/export/audio/mix-plan.ts';
import type { MixPlan } from '../src/export/audio/mix-types.ts';
import { mix } from '../src/export/audio/mixer.ts';

const INFO: HitSoundInfo = {
  hitSound: 0,
  normalSet: 1,
  additionSet: 1,
  index: 0,
  volume: 50,
  filename: '',
};

const setOf = (name: string): SampleSet => ({
  loops: [{ kind: 'slide', start: 3000, end: 4000, info: INFO }],
  samplesOf: ({ type }) => [{ url: `${name}-${type}`, gain: 1 }],
  failSound: `${name}-fail`,
  storyboardSample: () => null,
  skinOnly: { samplesOf: () => [], failSound: null },
});

/** A play whose hit sounds fall at `times`, with one chosen skin besides its own. */
const playOfSounds = (name: string, times: number[], pitch: number): MixPlay => ({
  ...setOf(name),
  sounds: times.map((time) => ({ time, action: { type: 'hit', info: INFO } })),
  speed: { rate: 1, pitch },
  skins: new Map([['imported:own', setOf(`${name}-chosen`)]]),
});

const PLAYS = new PerPlay(playOfSounds('one', [2000, 5000, 30_000], 1), [
  [2, playOfSounds('two', [2500, 5000, 45_000], 1.5)],
]);
const FACTS = twoPlays(
  facts({ start: 1000, end: 20_000, failTime: 20_000 }),
  facts({ start: 1000, end: 50_000, failTime: 50_000 }),
);

const SCHEDULED: Parameters<typeof audioSchedule>[2] = {
  preview: false,
  solo: new Set(),
  range: null,
  offline: new Set(),
  frameMs: 1000 / 60,
};

function planOf(...tracks: AudioClip[][]): MixPlan {
  const value: EditTimeline = timeline({
    playExtent: { start: 1000, end: 20_000 },
    others: second(1000, 50_000),
    video: [
      videoTrack('one', [gameplay('g1', 0, 1000, 20_000)]),
      videoTrack('two', [ofSecond(gameplay('g2', 0, 1000, 50_000))]),
    ],
    audio: tracks.map((clips, index) => audioTrack(`a${index}`, clips)),
  });
  const schedule = audioSchedule(value, FACTS, SCHEDULED);
  return planMix({ schedule, plays: PLAYS, files: new Map() });
}

/** The loudest sample of the mix of `plan` in every tenth of a second, over a song of one tone. */
async function loudest(plan: MixPlan): Promise<number[]> {
  const tone = Float32Array.from({ length: 60 * 8000 }, (_, i) => 0.5 * Math.sin(i / 3));
  const music = { sampleRate: 8000, channels: [tone] };
  const { sampleRate, channels } = await mix(plan, { music, samples: new Map() });
  const step = sampleRate / 10;
  return Array.from({ length: Math.floor(channels[0]!.length / step) }, (_, n) =>
    channels[0]!.subarray(n * step, (n + 1) * step).reduce((most, x) => Math.max(most, x), 0),
  );
}

const heard = (plan: MixPlan) => plan.sounds.map(({ sample, at }) => [sample, at]);
const FIRST = playAudio('s1', 0, 1000, 50_000);
const SECOND = ofSecond(playAudio('s2', 0, 1000, 50_000));

describe('the mix of two plays', () => {
  it('has the song once, at the first play’s pitch, whether or not both have it on', () => {
    const { music } = planOf([FIRST], [SECOND]);
    expect(music).toHaveLength(1);
    expect(music[0]).toMatchObject({
      at: 0,
      duration: 49_000,
      from: 1000,
      speed: { rate: 1, pitch: 1 },
    });
    expect(planOf([], [SECOND]).music).toEqual([]);
  });

  it('has the sounds of each play at its own times, from its own samples', () => {
    expect(heard(planOf([FIRST], [SECOND]))).toEqual([
      ['one-hit', 1000],
      ['two-hit', 1500],
      ['one-slide', 2000],
      ['two-slide', 2000],
      ['one-hit', 4000],
      ['two-hit', 4000],
      ['one-hit', 29_000],
      ['two-hit', 44_000],
    ]);
  });

  it('has of each play what it has alone', () => {
    const both = planOf([FIRST], [SECOND]);
    const [one, two] = [planOf([FIRST], []), planOf([], [SECOND])];
    expect(both.music).toEqual(one.music);
    const own = (plan: MixPlan, name: string) =>
      plan.sounds.filter(({ sample }) => sample.startsWith(name));
    expect(own(both, 'one')).toEqual(one.sounds);
    expect(own(both, 'two')).toEqual(two.sounds);
  });

  it('has the song from the first picture on where the plays begin apart', async () => {
    const [one, two] = [
      { start: 3740, end: 20_000 },
      { start: 2240, end: 20_000 },
    ];
    const together = timeline({
      playExtent: two,
      others: second(two.start, two.end),
      video: [
        videoTrack('one', [gameplay('g1', 0, two.start, two.end)]),
        videoTrack('two', [ofSecond(gameplay('g2', 0, two.start, two.end))]),
      ],
      audio: [audioTrack('a', [playAudio('s1', 0, two.start, two.end)])],
    });
    const played = twoPlays(facts(one), facts(two));
    const value = fitTimelineToPlay(together, played);
    const schedule = audioSchedule(value, played, SCHEDULED);
    const plan = planMix({ schedule, plays: PLAYS, files: new Map() });
    const parts = await loudest(plan);
    expect(parts).toHaveLength(177);
    expect(Math.min(...parts)).toBeGreaterThan(0.45);
    expect(Math.max(...parts)).toBeLessThan(0.55);
  });

  it('plays each clip in the skin it chose, and each failure with its own play’s sound', () => {
    const chosen = <C extends AudioClip>(clip: C): C => ({ ...clip, skinId: 'imported:own' });
    const plan = planOf(
      [chosen(playAudio('s1', 0, 1000, 20_000)), failAudio('f1', 19_000, 1500)],
      [SECOND, chosen(ofSecond(failAudio('f2', 49_000, 1500)))],
    );
    expect(new Set(plan.sounds.map(({ sample }) => sample))).toEqual(
      new Set([
        'one-chosen-hit',
        'one-chosen-slide',
        'one-fail',
        'two-hit',
        'two-slide',
        'two-chosen-fail',
      ]),
    );
    expect(plan.music).toHaveLength(2);
  });
});
