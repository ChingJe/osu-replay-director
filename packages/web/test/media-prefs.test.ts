import { describe, expect, it } from 'vitest';
import { DEFAULT_MEDIA_PREFS, judgePrefsOf, parseMediaPrefs } from '../src/prefs/media-prefs.ts';
import { changedHalves } from '../src/prefs/prefs-split.ts';
import { DEFAULT_PREFS, parsePrefs } from '../src/prefs/prefs.ts';

describe('the media prefs', () => {
  it('start as all files linked, not asking, each track and balanced', () => {
    expect(DEFAULT_MEDIA_PREFS).toEqual({
      linkMode: 'all',
      askOnDrop: false,
      sounds: 'each',
      quality: 'balanced',
      pictureSeconds: 5,
    });
  });

  it('read back each valid field and default the rest', () => {
    expect(parseMediaPrefs(undefined)).toEqual(DEFAULT_MEDIA_PREFS);
    expect(
      parseMediaPrefs({
        linkMode: { above: 5 },
        askOnDrop: true,
        sounds: 'mixed',
        quality: 'high',
        pictureSeconds: 12.5,
      }),
    ).toEqual({
      linkMode: { above: 5 },
      askOnDrop: true,
      sounds: 'mixed',
      quality: 'high',
      pictureSeconds: 12.5,
    });
    // A picture lasts 1 to 600 seconds: out of range is taken at the nearest end (as the settings
    // row does), what is no number is the default.
    for (const [stored, kept] of [
      [0, 1],
      [0.5, 1],
      [601, 600],
      [-3, 1],
      [Number.POSITIVE_INFINITY, 600],
      ['5', 5],
      [null, 5],
      [Number.NaN, 5],
    ] as const) {
      expect(parseMediaPrefs({ pictureSeconds: stored }).pictureSeconds, String(stored)).toBe(kept);
    }
    expect(parseMediaPrefs({ pictureSeconds: 1 }).pictureSeconds).toBe(1);
    expect(parseMediaPrefs({ pictureSeconds: 600 }).pictureSeconds).toBe(600);
    expect(parseMediaPrefs({ linkMode: { above: -1 }, sounds: 'all', quality: 'best' })).toEqual(
      DEFAULT_MEDIA_PREFS,
    );
    expect(parseMediaPrefs({ linkMode: { above: 1.5 } })).toEqual(DEFAULT_MEDIA_PREFS);
    expect(parseMediaPrefs({ linkMode: 'sometimes' })).toEqual(DEFAULT_MEDIA_PREFS);
    expect(parseMediaPrefs({ linkMode: 'never' }).linkMode).toBe('never');
    expect(parseMediaPrefs({ linkMode: 'all' }).linkMode).toBe('all');
    expect(parseMediaPrefs({ askOnDrop: 'yes' }).askOnDrop).toBe(false);
  });

  it('all go with the user (portable)', () => {
    const prefs = {
      ...DEFAULT_PREFS,
      media: {
        linkMode: 'never',
        askOnDrop: true,
        sounds: 'none',
        quality: 'high',
        pictureSeconds: 8,
      },
    } as const;
    const { portable, machine } = changedHalves(prefs);
    expect(portable.media).toEqual({
      linkMode: 'never',
      askOnDrop: true,
      sounds: 'none',
      quality: 'high',
      pictureSeconds: 8,
    });
    expect(machine.media).toBeUndefined();
    // Nothing is written for what is as it was.
    const same = changedHalves(DEFAULT_PREFS);
    expect(same.portable.media).toBeUndefined();
    expect(same.machine.media).toBeUndefined();
    expect(parsePrefs({ media: { sounds: 'first' } }).media.sounds).toBe('first');
  });

  it('are told to the main process as far as it judges files by them', () => {
    expect(judgePrefsOf(DEFAULT_MEDIA_PREFS)).toEqual({
      linkMode: 'all',
      sounds: 'each',
      quality: 'balanced',
    });
  });
});
