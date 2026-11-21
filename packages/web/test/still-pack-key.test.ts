/** What makes a still picture of a pack another one: the pack, its version's hash, options, theme, inputs and size. */
import { describe, expect, it } from 'vitest';
import { CLASSIC_THEME, classicThemeWithAccent } from '@ord/core';
import type { StylePackManifest } from '@ord/core';
import { stillRequestKey } from '../src/render/pack/still-pack.ts';
import type { StillRequest } from '../src/render/pack/still-pack.ts';

const manifest = { id: 'example:results.plain' } as StylePackManifest;

function request(change: Partial<StillRequest> = {}): StillRequest {
  return {
    pack: { manifest, sha256: 'a'.repeat(64) },
    options: { bar: true, colour: '#ff5050' },
    theme: CLASSIC_THEME,
    pictures: { identity: 'none', of: () => null },
    fill: () => {},
    inputs: { time: 1000 },
    size: { width: 320, height: 180 },
    ...change,
  };
}

describe('the key of a still picture', () => {
  it('is the same for the same request, whatever its callbacks', () => {
    expect(stillRequestKey(request())).toBe(
      stillRequestKey(request({ fill: () => {}, pictures: { identity: 'none', of: () => null } })),
    );
  });

  it('changes with the version of the pack, the options, the theme, the inputs and the size', () => {
    const key = stillRequestKey(request());
    for (const changed of [
      request({ pack: { manifest, sha256: 'b'.repeat(64) } }),
      request({ options: { bar: false, colour: '#ff5050' } }),
      request({ theme: classicThemeWithAccent('#ff0000') }),
      request({ inputs: { time: 1001 } }),
      // What the pictures can give is part of the key, not left to the caller's inputs.
      request({ pictures: { identity: 'avatar:7', of: () => null } }),
      request({ size: { width: 640, height: 360 } }),
    ]) {
      expect(stillRequestKey(changed)).not.toBe(key);
    }
  });
});
