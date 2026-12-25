import { describe, expect, it } from 'vitest';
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

const heard = (value: EditTimeline, played: PlaysFacts = FACTS) =>
  audioSchedule(value, played, {
    preview: false,
    solo: new Set(),
    range: null,
    offline: new Set(),
    frameMs: 1000 / 60,
  }).gameplay;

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
      list.find((each) => each.kind === 'fail')!.stems.music.constant;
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
    // One that ends with its play goes with that play's end.
    expect(outOf(playAudio('s1', 0, 1000, 20_000), later).outPoint).toBe(22_000);
    expect(outOf(playAudio('s1', 0, 1000, 50_000), later).outPoint).toBe(50_000);
  });
});
