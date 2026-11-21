/**
 * The thumbnail of the style of an installed scene pack in the picker: the card as the pack
 * draws it once its entrance is done, for a made-up play (`SAMPLE_SCENE_DATA`), with the
 * style's options when it is the style in use and its defaults otherwise. Drawn by `StillPack`
 * (once per picture; the rest comes from its cache), so it shows what the pack really draws.
 * While it is drawn, and when it cannot be, the tile is blank.
 */

import {
  SAMPLE_SCENE_DATA,
  defaultOptions,
  sceneClock,
  sceneTimingOf,
  sceneValues,
} from '@ord/core';
import type { ComponentTheme, OptionValues, StyleDefinition } from '@ord/core';
import { el } from '../dom.ts';
import { stillPack } from '../render/pack/still-pack.ts';
import { scenePackOf } from '../scenes/create-scene-view.ts';
import { sceneFill } from '../scenes/scene-pack-view.ts';

/** The picture's size, pixels: a 16:9 tile, twice what it is shown at. */
const SIZE = Object.freeze({ width: 320, height: 180 });

/** The values of the made-up play: made once (the pack reads them, never changes them). */
const VALUES = sceneValues(SAMPLE_SCENE_DATA);

/**
 * The tile of `style` (a style of an installed scene pack). `options` are the option values it
 * is drawn with: those of the scene when `style` is in use, its defaults when it is not.
 */
export function sceneStillThumb(
  style: StyleDefinition,
  options: OptionValues | null,
  theme: Readonly<ComponentTheme>,
): HTMLElement {
  const canvas = el('canvas', {
    attrs: { width: String(SIZE.width), height: String(SIZE.height) },
  });
  const tile = el(
    'div',
    { class: 'studio-scene-thumb studio-scene-thumb--still', attrs: { 'aria-hidden': 'true' } },
    [canvas],
  );
  const pack = scenePackOf(style.id);
  const context = canvas.getContext('2d');
  if (pack === undefined || context === null) return tile;
  const timing = sceneTimingOf(pack.manifest);
  // The card at the moment its entrance is done, in a clip as long as its natural length.
  const clock = sceneClock(timing, timing.settle, timing.natural);
  void stillPack()
    .paint(
      {
        pack,
        options: options ?? defaultOptions(style.options),
        theme,
        pictures: () => null,
        fill: sceneFill(new Map(VALUES), clock),
        inputs: { scene: 'sample', time: clock.time, length: clock.length },
        size: SIZE,
      },
      context,
    )
    .catch((error: unknown) =>
      console.warn(`The thumbnail of ${style.id} could not be drawn.`, error),
    );
  return tile;
}
