/** The flags a still picture holds, and a flag that cannot be read being taken out of the values. */
import { describe, expect, it, vi } from 'vitest';
import type { Value } from '@ord/core';
import { AssetMedia } from '../src/render/media/asset-media.ts';
import type { PictureDecoder } from '../src/render/media/asset-media.ts';
import { flagKey } from '../src/render/media/flag-files.ts';
import { HeldFlags, withoutUnreadableFlags } from '../src/render/media/held-flags.ts';

/** A decoder with no flag to give: every key is missing. */
const NOTHING: PictureDecoder = {
  fetch: () => Promise.resolve(null),
  still: () => Promise.reject(new Error('no picture')),
  animation: () => Promise.reject(new Error('no picture')),
};

const values = (): Map<string, Value> =>
  new Map<string, Value>([
    ['player.flag', { kind: 'image', source: 'flag', id: 'FI' }],
    ['player.flag.ratio', 4 / 3],
    ['token.flag', { kind: 'image', source: 'flag', id: 'JP' }],
    ['player.country', 'FI'],
  ]);

describe('a flag that cannot be read', () => {
  it('stays while it loads and leaves the values once it has failed', async () => {
    const media = new AssetMedia(NOTHING);
    const flags = new HeldFlags(media);
    expect(flags.picture('FI')).toBeNull();
    const before = values();
    withoutUnreadableFlags(before, media);
    expect(before.get('player.flag')).not.toBeNull();

    expect(await flags.settle()).toBe(true);
    const after = values();
    withoutUnreadableFlags(after, media);
    expect(after.get('player.flag')).toBeNull();
    // As wide as without a flag.
    expect(after.get('player.flag.ratio')).toBe(1);
    // A flag nothing has asked for is not known to have failed.
    expect(after.get('token.flag')).not.toBeNull();
    expect(after.get('player.country')).toBe('FI');
  });

  it('is let go of with what held it', async () => {
    const media = new AssetMedia(NOTHING);
    const release = vi.spyOn(media, 'release');
    const flags = new HeldFlags(media);
    flags.picture('FI');
    flags.picture('FI');
    await flags.settle();
    flags.release();
    expect(release).toHaveBeenCalledOnce();
    expect(media.peek(flagKey('FI'))).toBeUndefined();
  });
});
