/**
 * The skin the video draws the play with at a moment, which the `{skin}` of a text is the name of:
 * the preview, the playback screen and the export all take it from `skinIdAt`.
 */
import { DEFAULT_PLAYFIELD_LOOK } from '@ord/core/edit';
import type { EditTimeline, PlayfieldLook } from '@ord/core/edit';
import { describe, expect, it } from 'vitest';
import { skinIdAt } from '../src/playback/skin-at.ts';
import { gameplay, timeline, videoTrack } from '../../core/test/edit-fixtures.ts';

const look = (skinId: string): PlayfieldLook => ({ ...DEFAULT_PLAYFIELD_LOOK, skinId });

/** One play cut at beatmap time 2000: the first part in Clean, the second in Flat. */
const split = (): EditTimeline =>
  timeline({
    video: [
      videoTrack('main', [
        gameplay('a', 0, 1000, 2000, { look: look('builtin:clean') }),
        gameplay('b', 1000, 2000, 3000, { look: look('builtin:flat') }),
      ]),
    ],
  });

describe('the skin drawn at a moment', () => {
  it('is that of the clip that plays the moment, and the first clip’s where none does', () => {
    const value = split();
    expect(skinIdAt(value, 1500)).toBe('builtin:clean');
    expect(skinIdAt(value, 2000)).toBe('builtin:flat');
    expect(skinIdAt(value, 2999)).toBe('builtin:flat');
    // A gap, before the first clip and after the last: the first clip's skin.
    expect(skinIdAt(value, 0)).toBe('builtin:clean');
    expect(skinIdAt(value, 9000)).toBe('builtin:clean');
  });

  it('skips a disabled clip and a clip on a disabled track, as the picture does', () => {
    const over = (extra: { disabled: boolean }, onTrack: boolean) =>
      timeline({
        video: [
          videoTrack('low', [gameplay('a', 0, 1000, 3000, { look: look('builtin:clean') })]),
          videoTrack(
            'high',
            [
              gameplay('b', 0, 1000, 3000, {
                look: look('builtin:flat'),
                ...(onTrack ? {} : extra),
              }),
            ],
            onTrack ? extra : {},
          ),
        ],
      });
    expect(skinIdAt(over({ disabled: false }, false), 1500)).toBe('builtin:flat');
    expect(skinIdAt(over({ disabled: true }, false), 1500)).toBe('builtin:clean');
    expect(skinIdAt(over({ disabled: true }, true), 1500)).toBe('builtin:clean');
  });

  it('is the default skin for a time line with no playfield clip', () => {
    expect(skinIdAt(timeline({ video: [videoTrack('t', [])] }), 100)).toBe(
      DEFAULT_PLAYFIELD_LOOK.skinId,
    );
  });
});
