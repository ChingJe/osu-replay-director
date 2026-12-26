/**
 * The values a thumbnail's pack reads, worked out from the thumbnail's data: the text of each
 * token (what was typed in place of the source's, else the source's), the facts of the play's
 * status, how it went (the result and the label of the combo), the caption's runs and the play's
 * mods. A pure function of the data: the same data gives the same values,
 * whenever and however often it is asked. The two pictures a thumbnail may read (`player.avatar`
 * and `beatmap.background`) are not here: the host that draws knows where they are.
 */

import { flagRatio, flagValue } from '../../flags.ts';
import { statusKind } from '../../text-status.ts';
import type { ThumbnailData } from '../../thumbnail/thumbnail-data.ts';
import { captionParts } from '../../thumbnail/thumbnail-result.ts';
import { tokensFor } from '../../text-template.ts';
import { STYLE_PACK_LIMITS } from '../../styles/style-pack-limits.ts';
import { modItem } from './mod-icon-items.ts';
import type { ModIconLookup } from './mod-icon-items.ts';
import type { Item, Value } from './values.ts';

/** The most facts `status.list` lists. */
const STATUS_FACTS = 3;

/** A text that may be empty as a value: an empty text is no value. */
function textOrNull(text: string | undefined): string | null {
  return text === undefined || text === '' ? null : text;
}

/**
 * Every value a thumbnail's pack can read of `data`, by name. `icons` are the mod icons of the
 * skin the thumbnail chose (absent: text badges): a mod the skin has an icon for carries it in
 * `play.modList`, and `play.hasModIcons` says whether any does. A mod written with its rate
 * (`DT(1.3x)`) has none.
 */
export function thumbnailValues(
  data: Readonly<ThumbnailData>,
  icons: ModIconLookup | null = null,
): Map<string, Value> {
  const values = new Map<string, Value>();
  for (const token of tokensFor('thumbnail')) {
    values.set(`token.${token}`, textOrNull(data.values[token]));
  }
  const country = textOrNull(data.values.country);
  values.set('token.flag', flagValue(country));
  values.set('token.flag.ratio', flagRatio(country));
  const top = textOrNull(data.status[0]);
  values.set('status.top', top);
  values.set('status.topKind', top === null ? null : statusKind(top));
  values.set('status.misses', textOrNull(data.misses));
  values.set(
    'status.list',
    data.status
      .filter((text) => text !== '')
      .slice(0, STATUS_FACTS)
      .map((text): Item => ({ text, kind: statusKind(text) })),
  );
  values.set('result.kind', data.result?.kind ?? null);
  values.set('result.text', data.result?.text ?? null);
  values.set('result.sub', data.result?.sub ?? null);
  values.set('play.comboText', data.comboLabel);
  values.set(
    'caption.parts',
    captionParts(data.values.caption ?? '')
      .slice(0, STYLE_PACK_LIMITS.captionParts)
      .map((part): Item => ({ ...part })),
  );
  const mods = data.mods
    .slice(0, STYLE_PACK_LIMITS.mods)
    .map((acronym): Item => modItem(acronym, icons));
  values.set('play.modList', mods);
  values.set(
    'play.hasModIcons',
    mods.some((mod) => mod.icon !== undefined),
  );
  return values;
}
