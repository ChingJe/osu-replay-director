import { describe, expect, it } from 'vitest';
import type { ElementClip, SongClip } from '@ord/core/edit';
import { sourceRange } from '../src/studio/panel/source-range.ts';

const BASE = { disabled: false, name: null, fadeInMs: 0, fadeOutMs: 0 };

const picture = (start: number, duration: number, inPoint: number, speed = 1): ElementClip =>
  ({
    id: 'p',
    kind: 'element',
    start,
    ...BASE,
    type: 'video',
    styleId: 'builtin:video.plain',
    options: {},
    anchor: 'auto',
    duration,
    replay: null,
    media: { inPoint, speed },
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
      covers: 1,
    });
  });

  it('covers more of the file of a clip at a speed', () => {
    expect(sourceRange(picture(5000, 4000, 1000, 2), 1000, 1)).toEqual({
      lasts: 4000,
      out: 9000,
      covers: 2,
    });
  });

  it('covers more of a song played at the play’s speed, and not of one at its own', () => {
    expect(sourceRange(song('normal'), 20_000, 1.5)).toEqual({
      lasts: 10_000,
      out: 30_000,
      covers: 1,
    });
    expect(sourceRange(song('play'), 20_000, 1.5)).toEqual({
      lasts: 10_000,
      out: 35_000,
      covers: 1.5,
    });
  });
});
