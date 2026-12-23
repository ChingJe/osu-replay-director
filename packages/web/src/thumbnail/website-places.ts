/** What the thumbnail and the YouTube text of a video draw of the osu! website. */

import { boardQueryOf, writesToken } from '@ord/core';
import type { ThumbnailDesign, TextToken, YoutubeTemplates } from '@ord/core';
import { boardNeeds, NO_NEEDS } from '../project/website-needs.ts';
import type { WebsiteNeeds } from '../project/website-needs.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';
import { shownPictures } from './shown-pictures.ts';
import { resolvedStyle, thumbnailPackOf } from './style-layer.ts';

/** The values of the Player section: any of them typed, and the thumbnail is not left to Auto. */
const PLAYER_VALUES: readonly TextToken[] = ['player', 'rank', 'country'];

const typed = (design: Readonly<ThumbnailDesign>, token: TextToken): boolean =>
  design.fields[token]?.kind === 'manual';

const countryTyped = (design: Readonly<ThumbnailDesign>): boolean =>
  design.player?.country !== undefined || typed(design, 'country');

/** Whether the thumbnail's picture writes the player's country, typed or not. */
function drawsCountry(design: Readonly<ThumbnailDesign>): boolean {
  const written = design.layers.some((layer) => {
    if (layer.hidden) return false;
    if (layer.type === 'text') return layer.text.includes('{country}');
    return layer.type === 'badge' && layer.source === 'custom' && layer.text.includes('{country}');
  });
  if (written || design.styleHidden) return written;
  const { styleId, options } = resolvedStyle({ design });
  const manifest = thumbnailPackOf(styleId)?.manifest;
  if (manifest === undefined) return false;
  const nodes = JSON.stringify([manifest.vars, manifest.root, manifest.keyframes]);
  return (
    /(?<![\w.])token\.country(?![\w])/.test(nodes) ||
    writesToken(currentStyles(), { type: 'thumbnail', styleId, options }, 'country')
  );
}

/** The Data tab's Player section. */
export function thumbnailPlayerNeeds(design: Readonly<ThumbnailDesign>): WebsiteNeeds {
  const avatar = shownPictures(design).avatar;
  const country = drawsCountry(design);
  const own = design.player !== undefined || PLAYER_VALUES.some((token) => typed(design, token));
  return {
    ...NO_NEEDS,
    player: avatar || (country && !countryTyped(design)),
    untyped: (avatar || country) && !own,
  };
}

/** The texts for YouTube: the country and the place their templates write. */
export function youtubeNeeds(
  design: Readonly<ThumbnailDesign>,
  { title, description }: Readonly<YoutubeTemplates>,
): WebsiteNeeds {
  const text = `${title}\n${description}`;
  const rank = text.includes('{rank}') && !typed(design, 'rank');
  const board = boardQueryOf(currentStyles(), {
    type: 'thumbnail',
    styleId: design.styleId,
    options: design.options,
  });
  return {
    ...boardNeeds(rank ? [board] : []),
    player: text.includes('{country}') && !countryTyped(design),
  };
}
