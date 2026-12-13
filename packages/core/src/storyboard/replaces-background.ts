/**
 * Whether a storyboard draws the beatmap's background picture itself, so that the picture is
 * left out under it (as osu!lazer's `Storyboard.ReplacesBackground`, MIT license). Any object of
 * the Background layer with that file counts, also one without commands (a bare sprite line is
 * enough, though it is never drawn). Names are compared without case and with both kinds of
 * slash alike.
 */

import type { Storyboard } from './types.ts';

const comparable = (path: string): string => path.replaceAll('\\', '/').toLowerCase();

export function storyboardReplacesBackground(
  storyboard: Storyboard,
  backgroundFile: string | null | undefined,
): boolean {
  if (backgroundFile === null || backgroundFile === undefined || backgroundFile === '')
    return false;
  const wanted = comparable(backgroundFile);
  return storyboard.layers.some(
    (layer) =>
      layer.name === 'Background' &&
      layer.elements.some(
        (element) => element.kind !== 'sample' && comparable(element.path) === wanted,
      ),
  );
}
