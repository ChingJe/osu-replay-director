// The selectors of the playfield look module that the live player asks for every frame: they find
// the clip that decides without making lists.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { backgroundClipAt } from '../src/edit/playfield-look.ts';
import type { EditTimeline } from '../src/edit/edit-timeline.ts';
import { background, gameplay, timeline, videoTrack } from './edit-fixtures.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

/** A play of 0–4000, a background of 0–2000 and another from 2000, the first dimmer. */
function twoBackgrounds(): EditTimeline {
  return timeline({
    video: [
      videoTrack('main', [
        gameplay('g', 0, 0, 4000),
        background('b1', 0, 2000, { dim: 0.2, blur: 4 }),
        background('b2', 2000, 2000, { dim: 0.9, blur: 12 }),
      ]),
    ],
  });
}

describe('the background clip behind the play', () => {
  it('is the clip that covers the moment', () => {
    const value = twoBackgrounds();
    expect(backgroundClipAt(value, 1000)?.id).toBe('b1');
    expect(backgroundClipAt(value, 2500)?.id).toBe('b2');
    // The end of a clip is not its own.
    expect(backgroundClipAt(value, 1999)?.id).toBe('b1');
    expect(backgroundClipAt(value, 2000)?.id).toBe('b2');
  });

  it('is the clip that starts first where none covers the moment, and none without a clip', () => {
    const value = twoBackgrounds();
    expect(backgroundClipAt(value, 9000)?.id).toBe('b1');
    const bare = timeline({ video: [videoTrack('main', [gameplay('g', 0, 0, 4000)])] });
    expect(backgroundClipAt(bare, 1000)).toBeNull();
  });
});

describe('asking every frame', () => {
  it('makes no list', () => {
    const value = twoBackgrounds();
    const lists = [
      vi.spyOn(Array.prototype, 'filter'),
      vi.spyOn(Array.prototype, 'map'),
      vi.spyOn(Array.prototype, 'flatMap'),
      vi.spyOn(Array.prototype, 'slice'),
    ];
    for (let ms = 0; ms < 4000; ms += 16) {
      backgroundClipAt(value, ms);
    }
    for (const spy of lists) expect(spy).not.toHaveBeenCalled();
  });
});
