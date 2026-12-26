/**
 * An animated picture in a clip: each frame is the one of the clip's time, the same whatever was
 * drawn before, as an export needs.
 */
import { defaultSkinIni } from '@ord/core';
import { PerPlay, applyEdit, clipLayers, lookKey } from '@ord/core/edit';
import type { EditTimeline, OwnValues } from '@ord/core/edit';
import { describe, expect, it } from 'vitest';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import { until } from '../../../test-support/timing.ts';
import { element, timeline, videoTrack } from '../../core/test/edit-fixtures.ts';
import { CTX } from '../../core/test/edit-ops-fixtures.ts';
import { input, planAt } from '../../core/test/edit-plan-fixtures.ts';
import { mediaNeeds, mediaSources, websitePicturesOf } from '../src/export/clip-media.ts';
import { ElementLayers } from '../src/render/hud/element-layers.ts';
import type { AssetMedia } from '../src/render/media/asset-media.ts';
import { pictureKey } from '../src/render/media/pictures.ts';
import {
  FULL_HD,
  GIF,
  ONCE,
  STATE,
  TEXTURES,
  WEBSITE,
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

/** Decodes the frame of `time`, as an export does before it draws it. */
const prepare = (media: AssetMedia, time: number, file = GIF): Promise<void> =>
  media.prepare([{ clip: 'clip', file, loop: false, time }]);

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
    // The beatmap's time stands still, as on a card: the clip's is what counts.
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

  it.each([
    ['chosen by hand', GIF, (media: AssetMedia) => cardWithCover(media, framed(0, GIF))],
    [
      'the website’s cover',
      pictureKey(WEBSITE),
      (media: AssetMedia) => cardWithWebsite(media, 'cover'),
    ],
    [
      'the website’s avatar',
      pictureKey(WEBSITE),
      (media: AssetMedia) => cardWithWebsite(media, 'avatar'),
    ],
  ])('plays on a card, and is there in the first draw: %s', async (_name, file, card) => {
    const { media } = fakeMedia();
    const view = await card(media);
    await view.loadPictures();
    view.update(150, 4000, { live: null, finalTag: false, clip: 'a' });
    expect(frameShown(view.display)).not.toBeNull();
    for (const [time, frame] of TIMES) {
      await prepare(media, 1000 + time, file);
      view.update(1000 + time, 4000);
      expect(frameShown(view.display), `${time} ms`).toBe((frame + 1) % 3);
    }
    view.destroy();
    // The view let go of what it held.
    expect(media.peek(file)).toBeUndefined();
  });
});

describe('an animated picture in an element of a video', () => {
  /** The frames the element shows at `times` (video ms), each decoded as an export decodes it. */
  async function framesAt(
    value: EditTimeline,
    file: string,
    times: readonly number[],
  ): Promise<(number | null)[]> {
    const { media } = fakeMedia();
    const look = lookOf('builtin:playerInfo.classic', { player: { avatar: framed(0, file) } });
    const layers = new ElementLayers(TEXTURES, defaultSkinIni(), WINDOWS, {
      looks: [{ ...look, key: lookKey(look) } as never],
      media,
    });
    layers.layout(FULL_HD);
    await media.use(file).loaded;
    const sources = mediaSources(value);
    const shown: (number | null)[] = [];
    for (const time of times) {
      const plan = clipLayers(planAt(input(value), time).layers);
      const website = new PerPlay(websitePicturesOf(null, null));
      await media.prepare(mediaNeeds(sources, [plan], website).pictures);
      const layer = plan.find((one) => one.kind === 'element')!;
      const { front } = layers.show(layer.look, null, 'auto', STATE, 500, layer.clock);
      shown.push(frameShown(front));
    }
    layers.destroy();
    return shown;
  }

  const videoOf = (file: string, clockRate = 1): EditTimeline => {
    const look = lookOf('builtin:playerInfo.classic', { player: { avatar: framed(0, file) } });
    const clip = element('tag', 'playerInfo', 1250, 4000, look as never);
    return timeline({ video: [videoTrack('hud', [clip])], clockRate });
  };

  it('starts where its clip does, whatever the speed of the play', async () => {
    const times = [1250, 1351, 1451, 1551];
    expect(await framesAt(videoOf(GIF), GIF, times)).toEqual([0, 1, 2, 0]);
    expect(await framesAt(videoOf(GIF, 1.5), GIF, times)).toEqual([0, 1, 2, 0]);
  });

  it('plays once from where its clip starts, and holds its last frame', async () => {
    const times = [1250, 1351, 1451, 1551, 4000];
    expect(await framesAt(videoOf(ONCE), ONCE, times)).toEqual([0, 1, 2, 2, 2]);
  });

  it('goes on over a cut of its clip', async () => {
    const cut = applyEdit(
      videoOf(GIF),
      { op: 'split', clips: ['tag'], at: 1400, alone: true },
      CTX,
    );
    if (!cut.ok) throw new Error(cut.reason);
    expect(cut.timeline.video[0]!.clips).toHaveLength(2);
    expect(await framesAt(cut.timeline, GIF, [1380, 1420, 1451])).toEqual([1, 1, 2]);
  });
});
