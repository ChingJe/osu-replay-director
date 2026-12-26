/**
 * Clips of one animated picture drawn at different times: each draws a frame of its own, also
 * while the frame of its time is being decoded, and lets go of the frame it held when it leaves.
 */
import { defaultSkinIni } from '@ord/core';
import { lookKey } from '@ord/core/edit';
import type { OwnValues } from '@ord/core/edit';
import type { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import { until } from '../../../test-support/timing.ts';
import { ElementLayers } from '../src/render/hud/element-layers.ts';
import { createPickSurface } from '../src/studio/monitor/pick-surface.ts';
import { Hud } from '../src/render/hud/hud.ts';
import type { AssetMedia } from '../src/render/media/asset-media.ts';
import type { ScenePackView } from '../src/scenes/scene-pack-view.ts';
import { added, videoLook } from './hud-look.ts';
import {
  FRAME_BYTES,
  FULL_HD,
  GIF,
  STATE,
  TEXTURES,
  WINDOWS,
  cardWithCover,
  cardWithWebsite,
  fakeMedia,
  frameShown,
  framed,
  lookOf,
} from './own-picture-parts.ts';
import { useRecordingCanvases } from './recording-canvas.ts';

useRecordingCanvases();
fakeTextMeasuring();

/** Clips `a` and `b` drawing the animation (three frames of 100 ms, for ever). */
interface Surface {
  readonly media: AssetMedia;
  /** Draws `clip` at its time `time`, ms, the other where it was drawn last; the frame `clip` shows, null for none. */
  draw(clip: 'a' | 'b', time: number): number | null;
  destroy(): void;
}

/** What each surface's budget of decoded frames is: lowered by the tests of the memory. */
let budget = Infinity;

/** The preview and an export: clips of one look share the element that draws them. */
function elements(): Surface {
  const { media } = fakeMedia(() => budget);
  const own: OwnValues = { player: { avatar: framed(0, GIF) } };
  const look = lookOf('builtin:playerInfo.classic', own);
  const key = lookKey(look);
  const layers = new ElementLayers(TEXTURES, defaultSkinIni(), WINDOWS, {
    looks: [{ ...look, key } as never],
    media,
  });
  layers.layout(FULL_HD);
  return {
    media,
    draw: (clip, time) =>
      frameShown(layers.show(key, null, 'auto', STATE, 500, time, clip, own).front),
    destroy: () => layers.destroy(),
  };
}

/** Cards of one look, which share their view. */
async function cards(
  make: (media: AssetMedia) => Promise<ScenePackView> = (media) =>
    cardWithCover(media, framed(0, GIF)),
): Promise<Surface> {
  const { media } = fakeMedia(() => budget);
  const view = await make(media);
  return {
    media,
    draw: (clip, time) => {
      // A card shows the frame of its scene time; 1200 ms is a whole number of rounds.
      view.update(1200 + time, 4000, { live: null, finalTag: false, clip });
      return frameShown(view.display);
    },
    destroy: () => view.destroy(),
  };
}

/** The player's HUD, with clips of the picture on two tracks. */
function player(): Surface & { drawOnly(clocks: Record<string, number>): (number | null)[] } {
  const { media } = fakeMedia(() => budget);
  const clips = ['a', 'b'].map((id, track) => {
    const clip = added(id, 'image', 'builtin:image.plain', { file: GIF, fit: 'fill' });
    return { ...clip, look: { ...clip.look, key: `${clip.look.look}@${track}`, track } };
  });
  let clocks: Record<string, number> = {};
  const base = videoLook(clips, { media });
  const hud = new Hud(TEXTURES, defaultSkinIni(), WINDOWS, {
    ...base,
    shown: () =>
      new Map(
        [...base.shown!(0)!]
          .filter(([id]) => clocks[id] !== undefined)
          .map(([id, clip]) => [id, { ...clip, clock: clocks[id]! }]),
      ),
  });
  hud.layout(FULL_HD);
  const drawOnly = (next: Record<string, number>): (number | null)[] => {
    clocks = next;
    hud.update({ ...STATE, videoTime: 0 }, 0);
    return (hud.stack.over.children as Container[]).map((holder) => frameShown(holder));
  };
  const last: Record<string, number> = {};
  return {
    media,
    draw: (clip, time) => {
      last[clip] = time;
      return drawOnly({ ...last })[clip === 'a' ? 0 : 1]!;
    },
    drawOnly,
    destroy: () => hud.destroy(),
  };
}

const SURFACES: [string, () => Surface | Promise<Surface>][] = [
  ['in the preview and the export', elements],
  ['on cards', () => cards()],
  ['on cards, as the website’s avatar', () => cards((media) => cardWithWebsite(media, 'avatar'))],
  ['in the player', player],
];

/** Draws `clip` at `time` until the frame of that time is decoded and drawn. */
async function settle(surface: Surface, clip: 'a' | 'b', time: number, frame: number) {
  await until(() => surface.draw(clip, time) === frame, {
    what: `frame ${frame} of clip ${clip}`,
  });
}

describe.each(SURFACES)('two clips of one animated picture %s', (_name, make) => {
  it('draw their own frame when one starts and when one is moved', async () => {
    budget = Infinity;
    const surface = await make();
    await settle(surface, 'a', 150, 1);
    // B starts on a frame nothing has decoded yet: nothing, rather than the frame A shows.
    expect(surface.draw('b', 0), 'B as it starts').toBeNull();
    await settle(surface, 'b', 0, 0);
    expect(surface.draw('a', 150), 'A after B started').toBe(1);
    // B is moved to a frame not decoded yet: it keeps its own until that one is there.
    expect(surface.draw('b', 250), 'B moved').toBe(0);
    expect(surface.draw('a', 150), 'A while B is moved').toBe(1);
    await settle(surface, 'b', 250, 2);
    expect(surface.draw('a', 150), 'A after B was moved').toBe(1);
    surface.destroy();
  });

  it('draw their own frame when one loops back to its start', async () => {
    budget = Infinity;
    const surface = await make();
    await settle(surface, 'a', 250, 2);
    await settle(surface, 'b', 150, 1);
    // A goes from its last frame to its first, which nothing has decoded yet.
    expect(surface.draw('a', 320), 'A looping').toBe(2);
    expect(surface.draw('b', 150), 'B while A loops').toBe(1);
    await settle(surface, 'a', 320, 0);
    expect(surface.draw('b', 150), 'B after A looped').toBe(1);
    surface.destroy();
  });
});

describe('the frame a clip of an animated picture shows', () => {
  it('is kept while the clip is on screen, and let go of when it leaves the player', async () => {
    budget = Infinity;
    const surface = player();
    await settle(surface, 'a', 0, 0);
    await settle(surface, 'b', 150, 1);
    // Over the budget the frames on screen stay, one for each clip.
    budget = 0;
    surface.media.trim();
    expect(surface.drawOnly({ a: 0, b: 150 })).toEqual([0, 1]);
    expect(surface.media.frameBytes).toBe(2 * FRAME_BYTES);
    // B leaves the screen.
    expect(surface.drawOnly({ a: 0 })).toEqual([0, null]);
    expect(surface.media.frameBytes).toBe(FRAME_BYTES);
    expect(surface.media.peek(GIF)!.shows(1)).toBe(false);
    // The last one leaves too.
    surface.drawOnly({});
    expect(surface.media.frameBytes).toBe(0);
    surface.destroy();
  });

  it('is let go of when the clip leaves, also after a click looked at it', async () => {
    const { media } = fakeMedia();
    const picture = media.use(GIF);
    await picture.loaded;
    await media.prepare([{ clip: 'a', file: GIF, loop: false, time: 0 }]);
    const surface = createPickSurface({
      media,
      element: () => ({ type: 'image', options: { file: GIF } }),
      textLines: () => null,
    });
    surface.alphaAt({ clipId: 'a', clock: 0, x: 0, y: 0, width: 10, height: 10 });
    expect(picture.shows(0)).toBe(true);
    media.onScreen([]);
    expect(picture.shows(0)).toBe(false);
    media.release(picture);
  });

  it('is let go of when the preview no longer shows the clip', async () => {
    budget = Infinity;
    const surface = elements();
    await settle(surface, 'a', 0, 0);
    await settle(surface, 'b', 150, 1);
    budget = 0;
    surface.media.trim();
    expect(surface.media.frameBytes).toBe(2 * FRAME_BYTES);
    surface.media.onScreen([{ clip: 'a', file: GIF, loop: false, time: 0 }]);
    expect(surface.media.frameBytes).toBe(FRAME_BYTES);
    expect(surface.draw('a', 0)).toBe(0);
    surface.destroy();
  });
});
