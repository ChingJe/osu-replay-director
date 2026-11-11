import { describe, expect, it } from 'vitest';
import { ASSET_KEY, LINK_KEY, SHA256_HEX, checkAssetRefs, isLinkKey } from '../src/asset-refs.ts';
import { checkClipSource } from './media-source-fixture.ts';

const LINK = `link-${'0123456789abcdef'.repeat(2)}`;
const HASH = 'a'.repeat(64);

describe('the keys that name a file of the library', () => {
  it('are the SHA-256 of a copy or the key of a linked file, and nothing else', () => {
    expect(ASSET_KEY.test(HASH)).toBe(true);
    expect(ASSET_KEY.test(LINK)).toBe(true);
    expect(SHA256_HEX.test(LINK)).toBe(false);
    expect(LINK_KEY.test(HASH)).toBe(false);
    for (const bad of [
      '',
      'link-',
      `link-${'a'.repeat(31)}`,
      `link-${'a'.repeat(33)}`,
      `link-${'A'.repeat(32)}`,
      `link-${'g'.repeat(32)}`,
      `${LINK}\n`,
      `x${LINK}`,
      `../${LINK}`,
      'a'.repeat(63),
    ]) {
      expect(ASSET_KEY.test(bad), bad).toBe(false);
    }
    expect(isLinkKey(LINK)).toBe(true);
    expect(isLinkKey(HASH)).toBe(false);
  });

  it('are both accepted in the list of files of a job, with a file listed once', () => {
    const ref = (sha256: string) => ({ sha256, type: 'mp4', name: 'clip.mp4' });
    expect(() => checkAssetRefs([ref(HASH), ref(LINK)], 'assets')).not.toThrow();
    expect(() => checkAssetRefs([ref(LINK), ref(LINK)], 'assets')).toThrow(/not listed before/);
    expect(() => checkAssetRefs([ref('link-xyz')], 'assets')).toThrow(/SHA-256 or link key/);
  });

  it('are accepted by a media clip that plays a linked file', () => {
    expect(() => checkClipSource(LINK)).not.toThrow();
    expect(() => checkClipSource('link-zz')).toThrow(/SHA-256 or link key/);
  });
});
