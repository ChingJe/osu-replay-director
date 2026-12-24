/**
 * An animated picture of the user's in a clip: each frame is the one of its time (the video's in
 * an element, the card's own on a card), the same whatever was drawn before, as an export needs.
 */
import { defaultSkinIni } from '@ord/core';
import { lookKey } from '@ord/core/edit';
import type { OwnValues } from '@ord/core/edit';
import { describe, expect, it } from 'vitest';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import { until } from '../../../test-support/timing.ts';
import { ElementLayers } from '../src/render/hud/element-layers.ts';
import type { AssetMedia } from '../src/render/media/asset-media.ts';
import {
  FULL_HD,
  GIF,
  STATE,
  TEXTURES,
  WINDOWS,
  cardWithCover,
  fakeMedia,
  frameShown,
  framed,
  lookOf,
} from './own-picture-parts.ts';
import { useRecordingCanvases } from './recording-canvas.ts';

useRecordingCanvases();
fakeTextMeasuring();

/** Decodes the frame of `time`, as an export does before it draws it. */
const prepare = (media: AssetMedia, time: number): Promise<void> =>
  media.prepare([{ clip: 'clip', file: GIF, loop: false, time }]);

/** Times out of order, and the frame of each: three of 100 ms, for ever. */
const TIMES = [
  [150, 1],
  [0, 0],
  [250, 2],
  [420, 1],
  [99, 0],
] as const;

describe('an animated picture of the user’s', () => {
  it.each([
    ['the player’s avatar', 'builtin:playerInfo.classic', { player: { avatar: framed(0, GIF) } }],
    [
      'the picture of a leaderboard row',
      'builtin:leaderboard.avatar',
      { rows: { edits: { 's:1': { avatar: framed(0, GIF) } }, added: [] } },
    ],
  ] as [string, string, OwnValues][])('plays in an element: %s', async (_name, styleId, own) => {
    const { media, fetched } = fakeMedia();
    const look = lookOf(styleId, own);
    const key = lookKey(look);
    const layers = new ElementLayers(TEXTURES, defaultSkinIni(), WINDOWS, {
      looks: [{ ...look, key } as never],
      media,
    });
    layers.layout(FULL_HD);
    // The beatmap's time stands still, as on a card: the video's is what counts.
    const at = (time: number): number | null =>
      frameShown(layers.show(key, null, 'auto', STATE, 500, time, 'clip', own).front);
    await until(() => at(0) !== null, { what: 'the picture' });
    for (const [time, frame] of TIMES) {
      await prepare(media, time);
      expect(at(time), `${time} ms`).toBe(frame);
    }
    expect(fetched).toEqual([GIF]);
    layers.destroy();
  });

  it('plays on a card, and is there in the first draw', async () => {
    const { media } = fakeMedia();
    const view = await cardWithCover(media, framed(0, GIF));
    await view.loadPictures();
    view.update(150, 4000);
    expect(frameShown(view.display)).not.toBeNull();
    for (const [time, frame] of TIMES) {
      await prepare(media, 1000 + time);
      view.update(1000 + time, 4000);
      expect(frameShown(view.display), `${time} ms`).toBe((frame + 1) % 3);
    }
    view.destroy();
  });
});
