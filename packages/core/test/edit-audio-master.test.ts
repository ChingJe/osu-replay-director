import { describe, expect, it } from 'vitest';
import type { EditTimeline } from '../src/edit/edit-timeline.ts';
import { gainAt } from '../src/edit/gain-curve.ts';
import { failAudio, levelAt, playTimeline, schedule } from './edit-audio-fixtures.ts';
import { media, scene, song, audioTrack, videoTrack } from './edit-fixtures.ts';

/** A 4 s video of gameplay, or of a card first and then the gameplay. */
function video(cardFirst = false): EditTimeline {
  const value = playTimeline([[1000, 5000]]);
  if (cardFirst) value.video.unshift(videoTrack('c', [scene('card', 0, 1000)]));
  return value;
}

/** A video with a gameplay sound, a failure's sound with the failsound, a song and a file, mixed through `master`. */
function everything(master: Partial<EditTimeline['master']>): EditTimeline {
  const value = playTimeline([
    [1000, 3000],
    [40_000, 42_000],
  ]);
  value.audio[0]!.clips.push(failAudio('fs', 4000, 1500));
  value.audio.push(audioTrack('m', [song('song', 0, 0, 2000), media('file', 500, 1000)]));
  value.master = { ...value.master, ...master };
  return value;
}

/** Every level of a schedule that is not a stem's, to compare two schedules. */
function levels(value: ReturnType<typeof schedule>) {
  return [
    ...value.gameplay.map((entry) => entry.level),
    ...value.songs.map((entry) => entry.level),
    ...value.media.map((entry) => entry.level),
    ...value.oneShots.map((entry) => entry.level),
  ];
}

describe('audioSchedule: the master volume', () => {
  const off = { normalize: false };

  it('multiplies the level of every sound, the failsound included, by the master volume', () => {
    const plain = schedule(everything({ ...off, volumeDb: 0 }));
    const quieter = schedule(everything({ ...off, volumeDb: -6 }));
    expect(levels(plain)).toHaveLength(levels(quieter).length);
    expect(plain.oneShots.some((shot) => shot.sample === 'failsound')).toBe(true);
    expect(plain.songs).toHaveLength(1);
    levels(quieter).forEach((level, index) => {
      expect(level.constant).toBeCloseTo(levels(plain)[index]!.constant * 10 ** (-6 / 20), 12);
      expect(level.constant).toBeCloseTo(0.501187, 5);
    });
  });

  it('is a gain of exactly 1 and no master curve at 0 dB', () => {
    for (const normalize of [true, false]) {
      const value = schedule(everything({ normalize, volumeDb: 0 }));
      for (const level of levels(value)) expect(level.constant).toBe(1);
      expect(value.master).toEqual([]);
    }
  });

  it('takes a master of -60 dB as silence', () => {
    for (const normalize of [true, false]) {
      for (const level of levels(schedule(everything({ normalize, volumeDb: -60 })))) {
        expect(level.constant).toBe(0);
      }
    }
  });

  it('does not touch the stems, which are the track’s own', () => {
    const [entry] = schedule(everything({ ...off, volumeDb: -6 })).gameplay;
    expect(entry!.stems.music.constant).toBe(1);
  });

  it('leaves the schedule as it is whatever the master volume while the master normalises', () => {
    const reference = schedule(everything({ normalize: true, volumeDb: 0 }));
    for (const volumeDb of [-40, -6, 3, 12]) {
      expect(schedule(everything({ normalize: true, volumeDb })), String(volumeDb)).toStrictEqual(
        reference,
      );
    }
  });

  it('applies the volume again once the master stops normalising, the value having been kept', () => {
    const value = everything({ normalize: true, volumeDb: -6 });
    expect(levels(schedule(value)).every((level) => level.constant === 1)).toBe(true);
    value.master.normalize = false;
    expect(levels(schedule(value)).every((level) => level.constant < 1)).toBe(true);
  });
});

describe('audioSchedule: the fades of a range', () => {
  it('has no master curve for a range with no fade, and does not fade in at its start', () => {
    for (const cardFirst of [false, true]) {
      const { master, durationMs } = schedule(video(cardFirst), {
        range: { start: 1000, end: 3000, fadeMs: 0 },
      });
      expect(durationMs).toBe(2000);
      expect(master).toEqual([]);
    }
  });

  it('has no master curve for the whole video, and does not fade a video that starts with gameplay', () => {
    expect(schedule(video(false)).master).toEqual([]);
    expect(schedule(video(true)).master).toEqual([]);
  });

  it('fades in and out at both ends of a range with a fade, whatever the video starts with', () => {
    for (const cardFirst of [false, true]) {
      const { master, durationMs } = schedule(video(cardFirst), {
        range: { start: 1000, end: 3000, fadeMs: 500 },
      });
      expect(durationMs).toBe(2000);
      expect(gainAt(master, 0)).toBe(0);
      expect(gainAt(master, 250)).toBeCloseTo(0.5, 9);
      expect(gainAt(master, 500)).toBe(1);
      expect(gainAt(master, 1000)).toBe(1);
      expect(gainAt(master, 1750)).toBeCloseTo(0.5, 9);
      expect(gainAt(master, 2000)).toBe(0);
    }
  });

  it('lasts half the range at most: 1000 ms over a range of 1500 ms is 750 ms', () => {
    const { master, durationMs } = schedule(video(false), {
      range: { start: 0, end: 1500, fadeMs: 1000 },
    });
    expect(durationMs).toBe(1500);
    expect(gainAt(master, 0)).toBe(0);
    expect(gainAt(master, 375)).toBeCloseTo(0.5, 9);
    expect(gainAt(master, 750)).toBe(1);
    expect(gainAt(master, 1125)).toBeCloseTo(0.5, 9);
    expect(gainAt(master, 1500)).toBe(0);
  });

  it('does not change the sounds’ levels', () => {
    const plain = schedule(everything({}));
    const faded = schedule(everything({}), { range: { start: 0, end: 5500, fadeMs: 500 } });
    expect(faded.gameplay.map((entry) => levelAt(entry.level, 1000))).toEqual(
      plain.gameplay.map((entry) => levelAt(entry.level, 1000)),
    );
  });
});

describe('audioSchedule: the track of every sound', () => {
  it('names the audio track of the gameplay sound, the song, the media sound and the failsound', () => {
    const value = schedule(everything({}), {
      elements: new Map([
        [
          'custom-video',
          { type: 'video', asset: { sha256: 'b'.repeat(64), type: 'mp4', name: 'x' } },
        ],
      ]),
    });
    const game = value.gameplay[0]!.track;
    expect(game).toBeTruthy();
    expect(value.gameplay.every((entry) => entry.track === game)).toBe(true);
    expect(value.songs.map((entry) => entry.track)).toEqual(['m']);
    expect(value.media.map((entry) => entry.track)).toEqual(['m']);
    // The failsound is the track's whose sound it goes with (the failure's).
    const failsound = value.oneShots.find((shot) => shot.sample === 'failsound')!;
    expect(failsound.track).toBe(game);
  });

  it('keeps the track when the schedule is cut to a range', () => {
    const value = schedule(everything({}), {
      range: { start: 500, end: 3500, fadeMs: 0 },
      elements: new Map([
        [
          'custom-video',
          { type: 'video', asset: { sha256: 'b'.repeat(64), type: 'mp4', name: 'x' } },
        ],
      ]),
    });
    expect(value.media).toHaveLength(1);
    expect(value.songs.every((entry) => entry.track === 'm')).toBe(true);
    expect(value.media.every((entry) => entry.track === 'm')).toBe(true);
  });
});
