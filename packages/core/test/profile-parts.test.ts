import { describe, expect, it } from 'vitest';
import { profileWithAsset } from '../../../test-support/profiles.ts';
import { assetTypeOfBytes } from '../src/asset-magic.ts';
import { checkProfile } from '../src/profile/check-profile.ts';
import { profileWithParts, skinByName } from '../src/profile/profile-parts.ts';
import { PROFILE_PARTS } from '../src/profile/profile.ts';

describe('profileWithParts', () => {
  it('keeps the parts chosen, and the files only with the layout', () => {
    const profile = profileWithAsset();
    const some = profileWithParts(profile, ['theme', 'export', 'thumb' as never]);
    expect(Object.keys(some.parts)).toEqual(['theme', 'export']);
    expect(some.assets).toEqual([]);
    expect(some.manifest).toEqual(profile.manifest);
    expect(checkProfile(some)).toBeNull();
    const all = profileWithParts(profile, PROFILE_PARTS);
    expect(all).toEqual(profile);
    // Nothing is shared.
    all.parts.theme!.accent = '#000000';
    expect(profile.parts.theme!.accent).toBe('#ff5fa2');
  });
});

describe('skinByName', () => {
  it('finds a skin by its name, in any case', () => {
    const skins = [
      { id: 'a', name: 'skin' },
      { id: 'b', name: 'Skin' },
    ];
    expect(skinByName(skins, 'Skin')?.id).toBe('b');
    expect(skinByName(skins, 'SKIN')?.id).toBe('a');
    expect(skinByName(skins, 'Other')).toBeNull();
  });
});

describe('assetTypeOfBytes', () => {
  const bytes = (...values: (number | string)[]) =>
    new Uint8Array(
      values.flatMap((value) =>
        typeof value === 'string' ? [...value].map((c) => c.charCodeAt(0)) : [value],
      ),
    );
  it('tells each kind by its first bytes', () => {
    expect(assetTypeOfBytes(bytes(0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0a))).toBe('png');
    expect(assetTypeOfBytes(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('jpeg');
    expect(assetTypeOfBytes(bytes('RIFF', 0, 0, 0, 0, 'WEBP'))).toBe('webp');
    expect(assetTypeOfBytes(bytes('RIFF', 0, 0, 0, 0, 'WAVE'))).toBeNull();
    expect(assetTypeOfBytes(bytes('GIF89a'))).toBe('gif');
    expect(assetTypeOfBytes(bytes('GIF87a'))).toBe('gif');
    expect(assetTypeOfBytes(bytes(0, 0, 0, 0x20, 'ftypisom'))).toBe('mp4');
    expect(assetTypeOfBytes(bytes(0x1a, 0x45, 0xdf, 0xa3))).toBe('webm');
    expect(assetTypeOfBytes(bytes('<svg'))).toBeNull();
    expect(assetTypeOfBytes(bytes(0x89, 'PN'))).toBeNull();
  });
});
