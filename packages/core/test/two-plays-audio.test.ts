import { describe, expect, it } from 'vitest';
import { gameSoundIndex } from '../src/edit/audio-game-sound.ts';
import { audioSchedule } from '../src/edit/audio-schedule.ts';
import type { AudioSchedule } from '../src/edit/audio-schedule.ts';
import type { AudioClip, EditTimeline } from '../src/edit/edit-timeline.ts';
import { failSpans } from '../src/edit/fail-clock.ts';
import type { PlaysFacts } from '../src/edit/plays.ts';
import { failAudio } from './edit-audio-fixtures.ts';
import { audioTrack, facts, playAudio, song, timeline } from './edit-fixtures.ts';
import {
  alone,
  BOTH,
  factsAlone,
  ofSecond,
  second,
  sideBySide,
  twoPlays,
  unnamed,
} from './two-plays-fixtures.ts';

function heard(value: EditTimeline, played: PlaysFacts): AudioSchedule {
  return audioSchedule(value, played, {
    preview: false,
    solo: new Set(),
    range: null,
    offline: new Set(),
    frameMs: 1000 / 60,
  });
}

describe('the sounds of two plays', () => {
  it.each([1, 2] as const)('hears play %i as the time line of that play alone does', (play) => {
    const value = sideBySide();
    // The song the first play's sound leads into is not part of either alone.
    value.audio.splice(2, 1);
    const { gameplay } = heard(value, BOTH);
    const own = gameplay.filter((item) => (item.play ?? 1) === play);
    expect(own).toHaveLength(2);
    const expected = heard(alone(value, play), factsAlone(BOTH, play)).gameplay;
    expect(unnamed(own)).toEqual(expected.map((item) => ({ ...item, windDown: null })));
  });

  it('does not run a sound on into the other play’s, though both start at one moment', () => {
    const cut = (other: boolean) => {
      const next = playAudio('b', 10_000, 11_000, 21_000);
      return timeline({
        others: second(1000, 61_000),
        audio: [audioTrack('a', [playAudio('a', 0, 1000, 11_000), other ? ofSecond(next) : next])],
      });
    };
    const played = twoPlays(facts({}), facts({}));
    const [same, apart] = [false, true].map((other) => heard(cut(other), played).gameplay);
    expect(same!.map((item) => item.level.curves.length)).toEqual([1, 1]);
    expect(apart!.map((item) => item.level.curves.length)).toEqual([2, 2]);
    expect(apart!.map((item) => item.play)).toEqual([undefined, 2]);
  });

  it('keeps the song and the storyboard at their speed while one play fails', () => {
    const value = sideBySide();
    value.audio[2]!.clips = [song('m1', 40_000, 38_000, 8000, 'play')];
    const { gameplay, songs, oneShots } = heard(value, BOTH);
    expect(gameplay.find((item) => item.kind === 'fail')).toMatchObject({
      play: 2,
      windDown: null,
      source: { from: 40_000 },
    });
    expect(songs).toMatchObject([{ at: 40_000, duration: 8000, from: 38_000 }]);
    expect(oneShots).toMatchObject([{ sample: 'failsound', play: 2 }]);
    expect(failSpans(value)).toEqual([]);
    const own = alone(value, 2);
    expect(failSpans(own)).toHaveLength(1);
    expect(heard(own, factsAlone(BOTH, 2)).gameplay[1]!.windDown).toEqual({
      elapsed: 0,
      total: 1500,
    });
  });

  it('leads a sound into the failure of its own play only', () => {
    const value = sideBySide();
    // The first play's sound ends where the second fails.
    value.audio[0]!.clips = [playAudio('s1', 12_000, 1000, 31_000)];
    const { gameplay } = heard(value, BOTH);
    const end = (id: string) => {
      const item = gameplay.find((each) => each.clipId === id)!;
      return item.at + item.duration;
    };
    expect(end('s1')).toBeLessThanOrEqual(42_000);
    expect(end('s2')).toBeCloseTo(42_040, 6);
  });

  it('ends a sound with the replay of its own play', () => {
    const only = (clips: AudioClip[], play: 1 | 2) => {
      const value = timeline({ others: second(5000, 40_000), audio: [audioTrack('a', clips)] });
      const { gameplay } = heard(value, BOTH);
      expect(unnamed(gameplay)).toEqual(heard(alone(value, play), factsAlone(BOTH, play)).gameplay);
      return gameplay;
    };
    const [past] = only([ofSecond(playAudio('s', 0, 20_000, 50_000))], 2);
    expect(past!.at + past!.duration).toBeCloseTo(20_000, 6);
    // Two stretches that touch have nothing to cross over with at either end of the replay.
    const touching = [playAudio('a', 0, 20_000, 40_000), playAudio('b', 20_000, 5000, 30_000)];
    expect(only(touching.map(ofSecond), 2)[1]!.at).toBe(20_000);
    expect(only(touching, 1)[1]!.at).toBeLessThan(20_000);
  });

  it('takes an effect for the failure sound of its own play only', () => {
    const value = sideBySide();
    value.audio = [audioTrack('a', [failAudio('fs', 42_000, 1500)])];
    value.links = [];
    const curves = (clip: AudioClip) => {
      value.audio[0]!.clips = [clip];
      return heard(value, BOTH).gameplay[0]!.level.curves;
    };
    const own = curves(ofSecond(failAudio('fs', 42_000, 1500)));
    expect(curves(failAudio('fs', 42_000, 1500))).not.toEqual(own);
  });

  it('says for each play which of its sounds is heard at a moment of the beatmap', () => {
    const value = sideBySide();
    value.audio[0]!.clips = [{ ...playAudio('s1', 3000, 1000, 31_000), skinId: 'builtin:flat' }];
    value.audio[1]!.clips = value.audio[1]!.clips.map((clip) => ({
      ...clip,
      skinId: 'builtin:neon',
    }));
    const plan = heard(value, BOTH);
    const [first, other] = [gameSoundIndex(plan, value, 1), gameSoundIndex(plan, value, 2)];
    expect(first.at(5000, 'play')?.skinId).toBe('builtin:flat');
    expect(other.at(5000, 'play')?.skinId).toBe('builtin:neon');
    expect(first.at(35_000, 'play')).toBeNull();
    expect(other.at(35_000, 'play')?.skinId).toBe('builtin:neon');
    expect(first.at(40_000, 'fail')).toBeNull();
    expect(other.at(40_000, 'fail')?.skinId).toBe('builtin:neon');
    expect(first.all).toHaveLength(1);
  });
});
