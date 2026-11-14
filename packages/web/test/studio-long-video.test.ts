import { describe, expect, it } from 'vitest';
import { DEFAULT_MEDIA_PREFS } from '../src/prefs/media-prefs.ts';
import type { LongVideoPrefs } from '../src/prefs/media-prefs.ts';
import {
  isLongPlacing,
  longLength,
  settleLength,
  trimmedLength,
} from '../src/studio/media/long-video.ts';
import type { LongAnswer, LongQuestion, LongVideoHost } from '../src/studio/media/long-video.ts';

const PREFS = DEFAULT_MEDIA_PREFS.longVideo;
const MIN = 60_000;

describe('what counts as a long placing', () => {
  it('is a file of more than 15 minutes that makes the project three times as long', () => {
    // 2 h into a 2:29 project: long.
    expect(isLongPlacing(PREFS, 120 * MIN, 0, 149_000)).toBe(true);
    // Exactly 15 minutes is not more than 15 minutes.
    expect(isLongPlacing(PREFS, 15 * MIN, 0, 149_000)).toBe(false);
    // 20 minutes into a 20 minute project makes it 2 times as long, not 3.
    expect(isLongPlacing(PREFS, 20 * MIN, 0, 20 * MIN)).toBe(false);
    // Starting later makes the project longer: 20 min from 40 min is 60 min, 3 times 20.
    expect(isLongPlacing(PREFS, 20 * MIN, 40 * MIN, 20 * MIN)).toBe(true);
    // An empty project: any file over the minimum.
    expect(isLongPlacing(PREFS, 16 * MIN, 0, 0)).toBe(true);
  });

  it('reads both numbers from the settings', () => {
    const prefs: LongVideoPrefs = { ...PREFS, minMinutes: 5, ratio: 1.5 };
    expect(isLongPlacing(prefs, 6 * MIN, 0, 5 * MIN)).toBe(false);
    expect(isLongPlacing(prefs, 8 * MIN, 0, 5 * MIN)).toBe(true);
  });
});

describe('cutting a clip where the video ends', () => {
  it('lasts from the start to the end on whole frames, and needs room for a clip', () => {
    expect(trimmedLength(10_000, 149_000, 20)).toBe(139_000);
    expect(trimmedLength(10_005, 149_000, 20)).toBe(138_980);
    expect(trimmedLength(148_950, 149_000, 20)).toBeNull();
    expect(trimmedLength(149_000, 149_000, 20)).toBeNull();
    expect(trimmedLength(160_000, 149_000, 20)).toBeNull();
  });
});

describe('asking about a long video', () => {
  const file = { name: 'rec.mkv', length: 120 * MIN, at: 0, end: 149_000, frameMs: 20 };
  const host = (
    prefs: LongVideoPrefs,
    answer: LongAnswer = { choice: 'cancel' },
  ): LongVideoHost & { asked: LongQuestion[]; kept: ('trim' | 'all')[] } => {
    const asked: LongQuestion[] = [];
    const kept: ('trim' | 'all')[] = [];
    return {
      asked,
      kept,
      prefs: () => prefs,
      ask: async (question) => {
        asked.push(question);
        return answer;
      },
      remember: (choice) => kept.push(choice),
    };
  };

  it('does not ask about a placing that is not long', async () => {
    const quiet = host(PREFS);
    expect(await settleLength(quiet, { ...file, length: 5 * MIN })).toBe('whole');
    expect(quiet.asked).toEqual([]);
  });

  it('asks, tells how long the cut clip would be, and gives the answer', async () => {
    const trim = host(PREFS, { choice: 'trim', remember: false });
    expect(await settleLength(trim, file)).toBe('trim');
    expect(trim.asked).toEqual([
      { name: 'rec.mkv', length: 120 * MIN, at: 0, end: 149_000, trimmed: 149_000 },
    ]);
    expect(trim.kept).toEqual([]);
    expect(await settleLength(host(PREFS, { choice: 'all', remember: false }), file)).toBe('whole');
    expect(await settleLength(host(PREFS), file)).toBe('cancel');
  });

  it('remembers the choice when asked to, never a cancel', async () => {
    const remembering = host(PREFS, { choice: 'all', remember: true });
    expect(await settleLength(remembering, file)).toBe('whole');
    expect(remembering.kept).toEqual(['all']);
    const cancelled = host(PREFS);
    await settleLength(cancelled, file);
    expect(cancelled.kept).toEqual([]);
  });

  it('does not ask again once the choice is remembered', async () => {
    const all = host({ ...PREFS, ask: false, remembered: 'all' });
    expect(await settleLength(all, file)).toBe('whole');
    const trim = host({ ...PREFS, ask: false, remembered: 'trim' });
    expect(await settleLength(trim, file)).toBe('trim');
    expect([...all.asked, ...trim.asked]).toEqual([]);
  });

  it('asks again when the remembered cut has no room, and says so', async () => {
    const stuck = host(
      { ...PREFS, ask: false, remembered: 'trim' },
      { choice: 'all', remember: false },
    );
    expect(await settleLength(stuck, { ...file, at: 149_000 })).toBe('whole');
    expect(stuck.asked[0]!.trimmed).toBeNull();
  });
});

describe('a length in words', () => {
  it('says minutes under an hour, else hours and minutes', () => {
    expect(longLength(45 * MIN)).toBe('45 min');
    expect(longLength(60 * MIN)).toBe('1 h');
    expect(longLength(121 * MIN)).toBe('2 h 1 min');
    expect(longLength(20_000)).toBe('1 min');
  });
});
