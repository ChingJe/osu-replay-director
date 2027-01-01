/**
 * The thumbnail of the style of an installed scene pack in the picker: the card as the pack
 * draws it once its entrance is done, for the project's play when its scene data is there and
 * for a made-up play (`SAMPLE_SCENE_DATA`) when it is not, with the style's options when it is
 * the style in use and its defaults otherwise. Drawn by `StillPack` (once per picture; the rest
 * comes from its cache), so it shows what the pack really draws. While it is drawn, and when it
 * cannot be, the tile is blank. The card's pictures (avatar, background, library files) are not
 * drawn in a tile.
 */

import {
  SAMPLE_SCENE_DATA,
  defaultOptions,
  sceneClock,
  sceneTimingOf,
  paramValues,
  sceneValues,
  shapeOfStyle,
} from '@ord/core';
import type { ComponentTheme, OptionValues, SceneData, StyleDefinition, Value } from '@ord/core';
import { el } from '../../dom.ts';
import { stillPack } from '../../render/pack/still-pack.ts';
import type { StillPictures } from '../../render/pack/still-pack.ts';
import { scenePackOf } from '../../scenes/create-scene-view.ts';
import { withoutMissingPictures } from '../../scenes/card-play.ts';
import { sceneFill } from '../../scenes/scene-pack-view.ts';

/** The picture's size for a card of each shape, pixels: twice what the tile is shown at. */
const SIZES = Object.freeze({
  horizontal: Object.freeze({ width: 320, height: 180 }),
  vertical: Object.freeze({ width: 180, height: 320 }),
});

/** The tile's pictures: none, whatever the data names. */
const NO_PICTURES: StillPictures = Object.freeze({ identity: 'none', of: () => null });
const NO_IMAGES = Object.freeze({ avatar: null, background: null });

/**
 * The values of a play's scene data, made once for each play (a pack reads them, never changes
 * them), with a number that names the play in the cache's key. The project's scene data is made
 * once and not changed, so the same object is the same play.
 */
interface PlayRead {
  readonly values: ReadonlyMap<string, Value>;
  readonly id: number;
}

const READS = new WeakMap<SceneData, PlayRead>();
let made = 0;

function readOf(data: SceneData): PlayRead {
  let read = READS.get(data);
  if (read === undefined) {
    read = { values: sceneValues(data), id: made++ };
    READS.set(data, read);
  }
  return read;
}

/**
 * The tile of `style` (a style of an installed scene pack). `options` are the option values it
 * is drawn with: those of the scene when `style` is in use, its defaults when it is not. `data`
 * is the project's scene data, null while there is none (the made-up play is drawn then).
 */
export function sceneStillThumb(
  style: StyleDefinition,
  options: OptionValues | null,
  theme: Readonly<ComponentTheme>,
  data: Readonly<SceneData> | null,
): HTMLElement {
  const shape = shapeOfStyle(style);
  const size = SIZES[shape];
  const canvas = el('canvas', {
    attrs: { width: String(size.width), height: String(size.height) },
  });
  const tall = shape === 'vertical' ? ' studio-scene-thumb--tall' : '';
  const tile = el(
    'div',
    {
      class: `studio-scene-thumb studio-scene-thumb--still${tall}`,
      attrs: { 'aria-hidden': 'true' },
    },
    [canvas],
  );
  const pack = scenePackOf(style.id);
  const context = canvas.getContext('2d');
  if (pack === undefined || context === null) return tile;
  const drawn = options ?? defaultOptions(style.options);
  const timing = sceneTimingOf(pack.manifest, paramValues(pack.manifest, drawn, theme));
  // The card at the moment its entrance is done, in a clip as long as its natural length.
  const clock = sceneClock(timing, timing.settle, timing.natural);
  const play = readOf(data ?? SAMPLE_SCENE_DATA);
  // No picture is drawn in a tile, so the card shows what it shows for a player without an avatar.
  const values = new Map(play.values);
  withoutMissingPictures(values, NO_IMAGES);
  // While a slider is dragged each step makes a new tile and drops the last one: a tile that is
  // out of the page when its turn comes is not drawn.
  void stillPack()
    .paint(
      {
        pack,
        options: drawn,
        theme,
        pictures: NO_PICTURES,
        fill: sceneFill(values, clock),
        inputs: { play: play.id, time: clock.time, length: clock.length },
        size,
      },
      context,
      () => canvas.isConnected,
    )
    .catch((error: unknown) =>
      console.warn(`The thumbnail of ${style.id} could not be drawn.`, error),
    );
  return tile;
}
