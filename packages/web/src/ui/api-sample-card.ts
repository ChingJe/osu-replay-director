/** The player card of the pictures of what the osu! API adds, with its data or without. */

import {
  CLASSIC_THEME,
  defaultOptions,
  defaultStyleId,
  sceneClock,
  sceneTimingOf,
  paramValues,
  sceneValues,
} from '@ord/core';
import type { SceneData } from '@ord/core';
import { el } from '../dom.ts';
import { loadHudFont } from '../render/hud/font.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';
import { stillPack } from '../render/pack/still-pack.ts';
import type { StillPictures, StillRequest } from '../render/pack/still-pack.ts';
import { scenePackOf } from '../scenes/create-scene-view.ts';
import { withoutMissingPictures } from '../scenes/card-play.ts';
import { sceneFill } from '../scenes/scene-pack-view.ts';
import { API_SAMPLE } from './api-sample.ts';
import { samplePictures } from './sample-avatar.ts';

/** The pixels of a card's picture, twice what it is shown at or more. */
const SIZE = Object.freeze({ width: 640, height: 360 });

const NO_PICTURES: StillPictures = { identity: 'none', of: () => null };
const NO_IMAGES = Object.freeze({ avatar: null, background: null });

function offline(): SceneData {
  const data: SceneData = API_SAMPLE;
  return { ...data, player: { ...data.player, online: null }, online: null };
}

/** Null where the default player card is not a pack that can be drawn. */
export function sampleCardRequest(
  connected: boolean,
  pictures: StillPictures = NO_PICTURES,
): StillRequest | null {
  const id = defaultStyleId('playerCard');
  const style = currentStyles().get(id);
  const pack = scenePackOf(id);
  if (style === undefined || pack === undefined) return null;
  const options = defaultOptions(style.options);
  const timing = sceneTimingOf(pack.manifest, paramValues(pack.manifest, options, CLASSIC_THEME));
  const clock = sceneClock(timing, timing.settle, timing.natural);
  const values = new Map(sceneValues(connected ? API_SAMPLE : offline()));
  withoutMissingPictures(values, NO_IMAGES);
  if (connected) values.set('player.avatar', { kind: 'image', source: 'avatar', id: 'sample' });
  return {
    pack,
    options,
    theme: CLASSIC_THEME,
    pictures,
    fill: sceneFill(values, clock),
    inputs: { sample: 'player card', connected },
    size: SIZE,
  };
}

export function sampleCard(connected: boolean): HTMLCanvasElement {
  const canvas = el('canvas', {
    class: 'sample-card',
    attrs: { width: String(SIZE.width), height: String(SIZE.height) },
  });
  const context = canvas.getContext('2d');
  if (context === null) return canvas;
  // Text drawn before the fonts are loaded would be kept in a fallback font.
  void Promise.all([loadHudFont(), connected ? samplePictures() : NO_PICTURES])
    .then(([, pictures]) => {
      const request = sampleCardRequest(connected, pictures);
      if (request === null) return undefined;
      return stillPack().paint(request, context, () => canvas.isConnected);
    })
    .catch((error: unknown) => console.warn('A picture of a player card was not drawn.', error));
  return canvas;
}
