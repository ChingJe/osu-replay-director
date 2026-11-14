import { describe, expect, it } from 'vitest';
import { DEFAULT_MEDIA_PREFS, judgePrefsOf, parseMediaPrefs } from '../src/prefs/media-prefs.ts';
import { changedHalves } from '../src/prefs/prefs-split.ts';
import { DEFAULT_PREFS, parsePrefs } from '../src/prefs/prefs.ts';

describe('the media prefs', () => {
  it('start as 1 GB, each track, balanced and nothing measured', () => {
    expect(DEFAULT_MEDIA_PREFS).toEqual({
      linkAboveBytes: 1024 ** 3,
      sounds: 'each',
      quality: 'balanced',
      convertSpeed: null,
      pictureSeconds: 5,
    });
  });

  it('read back each valid field and default the rest', () => {
    expect(parseMediaPrefs(undefined)).toEqual(DEFAULT_MEDIA_PREFS);
    expect(
      parseMediaPrefs({
        linkAboveBytes: 5,
        sounds: 'mixed',
        quality: 'high',
        convertSpeed: 2e6,
        pictureSeconds: 12.5,
      }),
    ).toEqual({
      linkAboveBytes: 5,
      sounds: 'mixed',
      quality: 'high',
      convertSpeed: 2e6,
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
    expect(
      parseMediaPrefs({ linkAboveBytes: -1, sounds: 'all', quality: 'best', convertSpeed: 0 }),
    ).toEqual(DEFAULT_MEDIA_PREFS);
    expect(parseMediaPrefs({ linkAboveBytes: 1.5, convertSpeed: 'fast' })).toEqual(
      DEFAULT_MEDIA_PREFS,
    );
  });

  it('go with the user (portable) except how fast this computer converts, which stays here', () => {
    const prefs = {
      ...DEFAULT_PREFS,
      media: {
        linkAboveBytes: 0,
        sounds: 'none',
        quality: 'high',
        convertSpeed: 3e6,
        pictureSeconds: 8,
      },
    } as const;
    const { portable, machine } = changedHalves(prefs);
    expect(portable.media).toEqual({
      linkAboveBytes: 0,
      sounds: 'none',
      quality: 'high',
      pictureSeconds: 8,
    });
    expect(machine.media).toEqual({ convertSpeed: 3e6 });
    // Nothing is written for what is as it was.
    const same = changedHalves(DEFAULT_PREFS);
    expect(same.portable.media).toBeUndefined();
    expect(same.machine.media).toBeUndefined();
    expect(parsePrefs({ media: { sounds: 'first' } }).media.sounds).toBe('first');
  });

  it('are told to the main process as far as it judges files by them', () => {
    expect(judgePrefsOf(DEFAULT_MEDIA_PREFS)).toEqual({
      linkAboveBytes: 1024 ** 3,
      sounds: 'each',
      quality: 'balanced',
      convertSpeed: null,
    });
  });
});
