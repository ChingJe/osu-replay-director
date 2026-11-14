import { describe, expect, it } from 'vitest';
import type { ElementClip, SongClip } from '@ord/core/edit';
import { sourceRange } from '../src/studio/panel/source-range.ts';

const BASE = { disabled: false, name: null, fadeInMs: 0, fadeOutMs: 0 };

const picture = (start: number, duration: number, inPoint: number): ElementClip =>
  ({
    id: 'p',
    kind: 'element',
    start,
    ...BASE,
    elementId: 'custom-1',
    duration,
    replay: null,
    media: { inPoint },
  }) as ElementClip;

const song = (speed: SongClip['speed']): SongClip => ({
  id: 's',
  kind: 'song',
  start: 1000,
  ...BASE,
  gainDb: 0,
  volume: [],
  inPoint: 20_000,
  duration: 10_000,
  speed,
});

describe('where a clip ends in its file', () => {
  it('is the in point and how long the clip lasts', () => {
    expect(sourceRange(picture(5000, 119_200, 5_021_000), 5_021_000, 1.5)).toEqual({
      lasts: 119_200,
      out: 5_140_200,
    });
  });

  it('covers more of a song played at the play’s speed, and not of one at its own', () => {
    expect(sourceRange(song('normal'), 20_000, 1.5)).toEqual({ lasts: 10_000, out: 30_000 });
    expect(sourceRange(song('play'), 20_000, 1.5)).toEqual({ lasts: 10_000, out: 35_000 });
  });
});
