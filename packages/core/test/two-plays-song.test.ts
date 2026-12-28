import { describe, expect, it } from 'vitest';
import { gameSoundIndex } from '../src/edit/audio-game-sound.ts';
import { levelGainAt } from '../src/edit/audio-levels.ts';
import { audioSchedule } from '../src/edit/audio-schedule.ts';
import type { AudioClip, EditTimeline } from '../src/edit/edit-timeline.ts';
import { fitTimelineToPlay } from '../src/edit/fit-play.ts';
import { replayedEnd } from '../src/edit/ops/card-song.ts';
import { onePlay, soundExtentOf } from '../src/edit/plays.ts';
import type { PlaysFacts } from '../src/edit/plays.ts';
import { failAudio } from './edit-audio-fixtures.ts';
import {
  audioTrack,
  fail,
  facts,
  gameplay,
  playAudio,
  timeline,
  videoTrack,
} from './edit-fixtures.ts';
import { ofSecond, second, twoPlays } from './two-plays-fixtures.ts';

/** The first play fails at 20 s and the second runs on to 50 s, both from 1 s. */
const FACTS = twoPlays(
  facts({ start: 1000, end: 20_000, failTime: 20_000 }),
  facts({ start: 1000, end: 50_000 }),
);

function withSounds(clips: AudioClip[], more: AudioClip[] = []): EditTimeline {
  return timeline({
    playExtent: { start: 1000, end: 20_000 },
    others: second(1000, 50_000),
    video: [
      videoTrack('one', [gameplay('g1', 0, 1000, 20_000), fail('f1', 19_000)]),
      videoTrack('two', [ofSecond(gameplay('g2', 0, 1000, 50_000))]),
    ],
    audio: [audioTrack('a', clips), audioTrack('b', more)],
  });
}

const scheduled = (value: EditTimeline, played: PlaysFacts = FACTS) =>
  audioSchedule(value, played, {
    preview: false,
    solo: new Set(),
    range: null,
    offline: new Set(),
    frameMs: 1000 / 60,
  });
const heard = (...of: Parameters<typeof scheduled>) => scheduled(...of).gameplay;

describe('the song under two plays', () => {
  it('goes on to the end of the longer play in a sound of the first, and no further', () => {
    const [sound] = heard(withSounds([playAudio('s1', 0, 1000, 60_000)]));
    expect(sound!.at + sound!.duration).toBeCloseTo(49_000, 6);
    expect(levelGainAt(sound!.level, 30_000)).toBe(1);
    expect(levelGainAt(sound!.stems.music, 30_000)).toBe(1);
  });

  it('is all that is heard past the end of the first play', () => {
    const [on] = heard(withSounds([playAudio('s1', 0, 1000, 50_000)]));
    const [alone] = heard(withSounds([playAudio('s1', 0, 1000, 20_000)]));
    for (const stem of ['hitsounds', 'effects'] as const) {
      const gain = (of: typeof on, at: number) =>
        levelGainAt(of!.level, at) * levelGainAt(of!.stems[stem], at);
      for (const at of [5, 10_000, 18_985, 18_995, 18_999]) {
        expect(gain(on, at), `${stem} at ${at}`).toBeCloseTo(gain(alone, at), 9);
      }
      expect(gain(on, 19_000)).toBe(0);
      expect(gain(on, 40_000)).toBe(0);
    }
    const [past] = heard(withSounds([playAudio('s1', 25_000, 26_000, 50_000)]));
    expect(past!.stems.hitsounds.constant).toBe(0);
    expect(past!.stems.music.constant).toBe(1);
  });

  describe('before the start of the first play', () => {
    const LATE = twoPlays(
      facts({ start: 5000, end: 20_000, failTime: null }),
      facts({ start: 1000, end: 50_000 }),
    );
    const late = (...clips: AudioClip[]) => {
      const value = withSounds(clips);
      value.playExtent.start = 5000;
      return heard(value, LATE);
    };
    const gain = (of: ReturnType<typeof late>[number], stem: 'music' | 'effects', at: number) =>
      levelGainAt(of.level, at) * levelGainAt(of.stems[stem], at);

    it('is all that is heard', () => {
      const [on] = late(playAudio('s1', 0, 1000, 20_000));
      const [alone] = late(playAudio('s1', 4000, 5000, 20_000));
      expect([on!.at, on!.source.from]).toEqual([0, 1000]);
      for (const at of [100, 3900, 4005, 10_000]) expect(gain(on!, 'music', at)).toBe(1);
      for (const at of [0, 100, 3999, 4000]) expect(gain(on!, 'effects', at)).toBe(0);
      for (const at of [4005, 4015, 4021, 10_000, 18_990]) {
        expect(gain(on!, 'effects', at), `at ${at}`).toBeCloseTo(gain(alone!, 'effects', at), 9);
      }
      expect(on!.stems.hitsounds).toEqual(on!.stems.effects);
    });

    it('is all that is heard in a sound that ends there, or goes on past both ends', () => {
      const [before] = late(playAudio('s1', 0, 1000, 5000));
      expect(before!.stems.effects).toEqual({ constant: 0, curves: [] });
      expect(gain(before!, 'music', 2000)).toBe(1);
      const [through] = late(playAudio('s1', 0, 1000, 50_000));
      expect([2000, 10_000, 30_000].map((at) => gain(through!, 'effects', at))).toEqual([0, 1, 0]);
      expect([2000, 10_000, 30_000].map((at) => gain(through!, 'music', at))).toEqual([1, 1, 1]);
    });

    it('is there to cross over from another part of it', () => {
      const parts = late(playAudio('s1', 0, 10_000, 12_000), playAudio('s2', 2000, 2000, 9000));
      expect(parts.map(({ at }) => at)).toEqual([0, 1980]);
      const first = late(playAudio('s1', 0, 10_000, 12_000), playAudio('s2', 2000, 1000, 9000));
      expect(first.map(({ at }) => at)).toEqual([0, 2000]);
    });
  });

  it('meets the failure as a sound that ends there does', () => {
    const failing = [failAudio('fs', 19_000, 1500)];
    const on = heard(withSounds([playAudio('s1', 0, 1000, 50_000)], failing));
    const cut = heard(withSounds([playAudio('s1', 0, 1000, 20_000)], failing));
    const hits = (list: typeof on, at: number) => {
      const item = list.find((each) => each.kind === 'play')!;
      return levelGainAt(item.level, at) * levelGainAt(item.stems.hitsounds, at);
    };
    for (const at of [18_990, 19_010, 19_030]) expect(hits(on, at)).toBeCloseTo(hits(cut, at), 9);
    // The song is in the sound that goes on, so the failure does not play it again.
    const music = (list: typeof on) =>
      levelGainAt(list.find((each) => each.kind === 'fail')!.stems.music, 19_500);
    expect(music(on)).toBe(0);
    expect(music(cut)).toBe(1);
  });

  it('does not carry a sound of the second play past its end', () => {
    const value = withSounds([ofSecond(playAudio('s2', 0, 1000, 60_000))]);
    value.others![0]!.playExtent.end = 15_000;
    const [sound] = heard(
      value,
      twoPlays(FACTS.first, facts({ start: 1000, end: 15_000, failTime: 15_000 })),
    );
    expect(sound!.at + sound!.duration).toBeCloseTo(14_000, 6);
  });

  it('ends with the play in a time line of one', () => {
    const value = withSounds([playAudio('s1', 0, 1000, 50_000)]);
    value.video.pop();
    delete value.others;
    expect(soundExtentOf(value, 1)).toBe(value.playExtent);
    const [sound] = heard(value, onePlay(FACTS.first));
    expect(sound!.at + sound!.duration).toBeCloseTo(19_000, 6);
    expect(sound!.stems.hitsounds.curves).toEqual([]);
    expect(replayedEnd(value.audio[0]!.clips[0]!, value)).toBe(19_000);
  });

  it('ends for the cards where it ends for the mix', () => {
    const value = withSounds([playAudio('s1', 0, 1000, 50_000)]);
    expect(replayedEnd(value.audio[0]!.clips[0]!, value)).toBe(49_000);
  });

  it('follows the end of the longer play when the facts change', () => {
    const outOf = (clip: AudioClip, played: PlaysFacts) => {
      const fitted = fitTimelineToPlay(withSounds([clip]), played);
      return fitted.audio[0]!.clips[0] as ReturnType<typeof playAudio> as { outPoint: number };
    };
    const longer = twoPlays(FACTS.first, facts({ start: 1000, end: 55_000 }));
    expect(outOf(playAudio('s1', 0, 1000, 50_000), longer).outPoint).toBe(55_000);
    expect(outOf(playAudio('s1', 0, 1000, 30_000), longer).outPoint).toBe(30_000);
    expect(outOf(playAudio('s1', 0, 1000, 52_000), longer).outPoint).toBe(57_000);
    const later = twoPlays(
      facts({ start: 1000, end: 22_000, failTime: 22_000 }),
      facts({ start: 1000, end: 50_000 }),
    );
    expect(outOf(playAudio('s1', 0, 1000, 20_000), later).outPoint).toBe(20_000);
    expect(outOf(playAudio('s1', 0, 1000, 50_000), later).outPoint).toBe(50_000);
  });

  describe('across the failure of the first', () => {
    const songAt = (list: ReturnType<typeof heard>, at: number): number =>
      list
        .filter((item) => item.play === undefined && at > item.at && at < item.at + item.duration)
        .reduce(
          (sum, { level, stems }) => sum + levelGainAt(level, at) * levelGainAt(stems.music, at),
          0,
        );
    const cutAt = (at: number, resumed = at) => [
      playAudio('s1', 0, 1000, at + 1000),
      playAudio('s2', resumed, resumed + 1000, 50_000),
    ];
    const muted = playAudio('s1', 0, 1000, 50_000);
    muted.stems.musicDb = -60;
    const mutedAfter = cutAt(19_000);
    (mutedAfter[1] as typeof muted).stems.musicDb = -60;

    // The failure's own fade in is over at 19 040 ms: a song that does not lead into it has a dip.
    it.each<[string, AudioClip[], number, number]>([
      ['pulled past all it can play', [playAudio('s1', 0, 1000, 30_000)], 15_000, 19_040],
      ['cut at the failure', cutAt(19_000), 50_000, 18_900],
      ['cut in the failure', cutAt(20_000), 50_000, 18_900],
      ['ending in the failure', [playAudio('s1', 0, 1000, 21_000)], 50_000, 18_900],
      ['gone for a part of the failure', cutAt(19_400, 20_100), 50_000, 18_900],
      ['starting in the failure', [playAudio('s1', 19_500, 20_500, 50_000)], 50_000, 19_040],
      [
        'beside a play that ends in the failure',
        [playAudio('s1', 0, 1000, 50_000)],
        20_500,
        18_900,
      ],
      ['without the song', [muted], 50_000, 19_040],
      ['cut there before one without the song', mutedAfter, 50_000, 18_900],
      ['cut there after the end of the other play', cutAt(19_000), 15_000, 18_900],
      ['going on', [playAudio('s1', 0, 1000, 50_000)], 50_000, 18_900],
      ['ending with the play', [playAudio('s1', 0, 1000, 20_000)], 50_000, 18_900],
    ])('sounds once, all through it, with a sound %s', (_, clips, otherEnd, from) => {
      const value = withSounds(clips, [failAudio('fs', 19_000, 1500)]);
      value.others = second(1000, otherEnd);
      const list = heard(value, twoPlays(FACTS.first, facts({ start: 1000, end: otherEnd })));
      for (let at = from + 0.5; at < 20_460; at += 1) {
        expect(songAt(list, at), `at ${at}`).toBeCloseTo(1, 6);
      }
    });

    it.each([19_000, 18_990])('sounds once where another track has it from %i ms on', (from) => {
      const value = withSounds(cutAt(19_000).slice(0, 1), [failAudio('fs', 19_000, 1500)]);
      value.audio.push(audioTrack('c', [playAudio('s2', from, from + 1000, 50_000)]));
      const list = heard(value);
      for (let at = 19_010.5; at < 20_460; at += 1) {
        expect(songAt(list, at), `at ${at}`).toBeCloseTo(1, 6);
      }
      expect(songAt(list, 18_000)).toBe(1);
    });

    it('crosses over to another part of the song without the failure', () => {
      const clips = [playAudio('s1', 0, 1000, 20_000), playAudio('s2', 19_000, 30_000, 50_000)];
      const list = heard(withSounds(clips, [failAudio('fs', 19_000, 1500)]));
      const failure = list.find(({ kind }) => kind === 'fail')!;
      for (let at = 19_000.5; at < 20_500; at += 1) {
        expect(levelGainAt(failure.stems.music, at), `at ${at}`).toBe(0);
      }
      expect(songAt(list, 19_021)).toBeCloseTo(1, 6);
    });

    it('leaves the hit sounds of a sound cut there as the failure ends them', () => {
      const failing = [failAudio('fs', 19_000, 1500)];
      const [next] = heard(withSounds(cutAt(19_000), failing));
      const [alone] = heard(withSounds([playAudio('s1', 0, 1000, 20_000)], failing));
      const hits = ({ level, stems }: typeof next & object, at: number) =>
        levelGainAt(level, at) * levelGainAt(stems.hitsounds, at);
      expect(next!.duration).toBe(alone!.duration);
      for (const at of [18_990, 19_010, 19_030]) expect(hits(next!, at)).toBe(hits(alone!, at));
    });

    it('is known to be heard again where the sound that had it ends', () => {
      const clips = [playAudio('s1', 0, 1000, 21_000)];
      const value = withSounds(clips, [failAudio('fs', 19_000, 1500)]);
      const index = gameSoundIndex(scheduled(value), value, 1);
      expect(index.musicAt(20_500)).toBe(1);
      expect(index.musicAt(21_200)).toBe(1);
    });
  });
});
