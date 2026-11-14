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
      extendEndCard: true,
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
        extendEndCard: false,
      }),
    ).toEqual({
      linkAboveBytes: 5,
      sounds: 'mixed',
      quality: 'high',
      convertSpeed: 2e6,
      extendEndCard: false,
    });
    expect(parseMediaPrefs({ extendEndCard: 'no' }).extendEndCard).toBe(true);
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
        extendEndCard: false,
      },
    } as const;
    const { portable, machine } = changedHalves(prefs);
    expect(portable.media).toEqual({
      linkAboveBytes: 0,
      sounds: 'none',
      quality: 'high',
      extendEndCard: false,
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
