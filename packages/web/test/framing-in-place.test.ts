/**
 * Dragging a picture of the user's in its frame: the parts and the cards that show it follow at the
 * next draw, and nothing is made or loaded again. Clips of one picture framed otherwise share a
 * part, and each is drawn with its own framing.
 */
import { defaultSkinIni } from '@ord/core';
import { lookKey } from '@ord/core/edit';
import type { OwnValues } from '@ord/core/edit';
import { describe, expect, it } from 'vitest';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import { until } from '../../../test-support/timing.ts';
import { ElementLayers } from '../src/render/hud/element-layers.ts';
import { Hud } from '../src/render/hud/hud.ts';
import type { ElementShown } from '../src/render/types.ts';
import {
  FULL_HD,
  STATE,
  STILL,
  TEXTURES,
  WINDOWS,
  cardWithCover,
  fakeMedia,
  framed,
  lookOf,
  pictureAt,
} from './own-picture-parts.ts';
import { useRecordingCanvases } from './recording-canvas.ts';

useRecordingCanvases();
fakeTextMeasuring();

const cases: Record<string, { styleId: string; own: (x: number) => OwnValues }> = {
  'the player’s own avatar': {
    styleId: 'builtin:playerInfo.classic',
    own: (x) => ({ player: { avatar: framed(x) } }),
  },
  'the picture typed for a leaderboard row': {
    styleId: 'builtin:leaderboard.avatar',
    own: (x) => ({ rows: { edits: { 's:1': { avatar: framed(x) } }, added: [] } }),
  },
};

describe.each(Object.entries(cases))('%s, framed otherwise', (_name, { styleId, own }) => {
  const look = lookOf(styleId, own(0));
  const key = lookKey(look);

  it('moves in the part of an export and the preview, which is not made again', async () => {
    const { media, fetched } = fakeMedia();
    const layers = new ElementLayers(TEXTURES, defaultSkinIni(), WINDOWS, {
      looks: [{ ...look, key } as never],
      media,
    });
    layers.layout(FULL_HD);
    const at = (x: number): string | null =>
      pictureAt(layers.show(key, null, 'auto', STATE, 500, 0, 'clip', own(x)).front);
    await until(() => at(0) !== null, { what: 'the picture' });
    const centred = at(0);
    const left = at(-1);
    const right = at(1);
    expect(new Set([centred, left, right]).size).toBe(3);
    expect(left).not.toBeNull();
    expect(right).not.toBeNull();
    // Another clip of the look was drawn in between: each keeps its own framing.
    expect(at(-1)).toBe(left);
    expect(fetched).toEqual([STILL]);
    layers.destroy();
  });

  it('moves in the player’s HUD, which keeps its parts', async () => {
    const { media, fetched } = fakeMedia();
    let x = 0;
    const videoLook = () => ({
      looks: [{ ...lookOf(styleId, own(x)), key: `${key}@0`, look: key, track: 0 } as never],
      media,
      shown: () =>
        new Map([
          [
            'clip',
            {
              look: key,
              own: own(x),
              track: 0,
              anchor: 'auto',
              placement: {
                rect: null,
                position: [0, 0],
                scale: 1,
                rotation: 0,
                opacity: 1,
                crop: { left: 0, right: 0, top: 0, bottom: 0 },
              },
              opacity: 1,
              clock: 0,
            } as unknown as ElementShown,
          ],
        ]),
    });
    const hud = new Hud(TEXTURES, defaultSkinIni(), WINDOWS, videoLook());
    hud.layout(FULL_HD);
    const shown = (): string | null => {
      hud.update(STATE, 500, 500);
      return pictureAt(hud.stack.under) ?? pictureAt(hud.stack.over);
    };
    await until(() => shown() !== null, { what: 'the picture' });
    const centred = shown();
    x = -1;
    expect(hud.retarget(videoLook())).toBe(true);
    expect(shown()).not.toBe(centred);
    expect(fetched).toEqual([STILL]);
    hud.destroy();
  });
});

describe('the cover of a card, framed otherwise', () => {
  it.each([
    ['with the result', null],
    ['while the play is on', STATE],
  ])('moves in the view, which is not made again: %s', async (_name, live) => {
    const { media, fetched } = fakeMedia();
    const view = await cardWithCover(media, framed(0));
    await view.loadPictures();
    const at = (x: number): string | null => {
      view.update(1500, 4000, {
        live,
        finalTag: false,
        own: { player: { name: 'Someone', cover: framed(x) } },
      });
      return pictureAt(view.display);
    };
    // Loaded before it is first drawn.
    const centred = at(0);
    expect(centred).not.toBeNull();
    const left = at(-1);
    expect(left).not.toBe(centred);
    expect(at(1)).not.toBe(left);
    expect(at(-1)).toBe(left);
    expect(fetched).toEqual([STILL]);
    view.destroy();
  });
});

describe('the pictures in use while what draws them is made again', () => {
  it('stay loaded until they are let go of', async () => {
    const { media, fetched } = fakeMedia();
    const picture = media.use(STILL);
    await picture.loaded;
    const letGo = media.keepPictures();
    media.release(picture);
    const again = media.use(STILL);
    expect(again).toBe(picture);
    letGo();
    letGo();
    expect(media.peek(STILL)).toBe(picture);
    media.release(again);
    expect(media.peek(STILL)).toBeUndefined();
    expect(fetched).toEqual([STILL]);
  });
});
