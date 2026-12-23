// Which view of a video each clip gets when the clips on the screen change, whatever their order.
import { describe, expect, it } from 'vitest';
import { ClipViews } from '../src/render/media/clip-views.ts';
import type { ClipPlace } from '../src/render/media/clip-views.ts';
import type { VideoView } from '../src/render/media/video-view.ts';

/** Views that only have a name: the first is `v0`; one split off `v0` is `v0'`. */
function views() {
  let made = 0;
  const named = (name: string): VideoView =>
    ({ name, split: () => named(`${name}'`) }) as unknown as VideoView;
  const clips = new ClipViews(() => named(`v${made++}`));
  const nameOf = (view: VideoView) => (view as unknown as { name: string }).name;
  return {
    /** Puts the clips at `times`, ms, on the screen; the view each has. */
    show(times: Readonly<Record<string, number>>, looping: readonly string[] = []) {
      const places: ClipPlace[] = Object.entries(times).map(([clip, time]) => ({
        clip,
        loop: looping.includes(clip),
        time,
      }));
      clips.place(places);
      return Object.fromEntries(places.map(({ clip }) => [clip, nameOf(clips.of(clip))]));
    },
    get count() {
      return clips.count;
    },
  };
}

describe('the views of the clips of one video', () => {
  it.each([[['main', 'corner']], [['corner', 'main']]])(
    'go on at a cut with the clip that goes on, drawn in the order %j',
    (order) => {
      const studio = views();
      studio.show({ before: 3000 });
      const times: Record<string, number> = { main: 3016, corner: 12_000 };
      const shown = studio.show(Object.fromEntries(order.map((clip) => [clip, times[clip]!])));
      expect(shown).toEqual({ main: 'v0', corner: 'v1' });
    },
  );

  it.each([800, 1500, 10_000])(
    'stay with their clips, %i ms apart, when all are split where the clock stands',
    (apart) => {
      const studio = views();
      const [a, b] = [1000, 1000 + apart];
      studio.show({ a, b });
      expect(studio.show({ laterB: b, laterA: a })).toEqual({ laterB: 'v1', laterA: 'v0' });
      expect(studio.show({ a, b })).toEqual({ a: 'v0', b: 'v1' });
    },
  );

  it('go each to the nearest of the clips that start, taken as a whole', () => {
    const studio = views();
    studio.show({ a: 1000, b: 9000 });
    expect(studio.show({ c: 5200, d: 9100, e: 1500 })).toEqual({ c: 'v2', d: 'v1', e: 'v0' });
  });

  it('go to the clip after the frame shown before a nearer one behind it', () => {
    const studio = views();
    studio.show({ before: 3000 });
    expect(studio.show({ behind: 2990, after: 3033 })).toEqual({ behind: 'v1', after: 'v0' });
  });

  it('are one for clips that start together, and go on with both', () => {
    const studio = views();
    studio.show({ before: 3000 });
    expect(studio.show({ far: 8000, mirrored: 3016, main: 3016 })).toEqual({
      far: 'v1',
      mirrored: 'v0',
      main: 'v0',
    });
    expect(studio.count).toBe(2);
  });

  it('stay two when one clip only passes the other', () => {
    const studio = views();
    studio.show({ slow: 1016, fast: 1000 });
    expect(studio.show({ slow: 1032, fast: 1032 })).toEqual({ slow: 'v1', fast: 'v0' });
    expect(studio.show({ slow: 1048, fast: 1064 })).toEqual({ slow: 'v1', fast: 'v0' });
    // Once they go on together one is enough.
    studio.show({ slow: 1100, fast: 1100 });
    expect(studio.show({ slow: 1116, fast: 1116 })).toEqual({ slow: 'v1', fast: 'v1' });
  });

  it('are two for a clip that loops and one that does not, at the same time', () => {
    const studio = views();
    expect(studio.show({ once: 1000, looped: 1000 }, ['looped'])).toEqual({
      once: 'v0',
      looped: 'v1',
    });
  });
});
