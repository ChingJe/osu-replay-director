/**
 * Which look a slider miss mark gets from the skins in use, following
 * osu!lazer's `LegacySkin`, `OsuLegacySkinTransformer` and the order
 * `SkinManager` looks skins up in (the selected skin, then the classic
 * skin) (Copyright (c) ppy Pty Ltd, MIT Licence; see THIRD_PARTY_NOTICES.md).
 */

import type { SkinImageSource, SkinResolver } from '../skin/types.ts';
import type { MissMarkKind } from './anim/slider-miss-mark.ts';

/**
 * - `texture`: the mark is an image of the beatmap, the selected skin or the fallback skin.
 * - `none`: nothing is shown.
 *
 * lazer's fallback is its classic skin, which has a mark of its own, so a skin that lacks the
 * image still gets one: here the fallback skin's.
 */
export type MissMarkLook = 'texture' | 'none';

/** The skin element that holds each kind's mark. */
export const MISS_MARK_ELEMENT: Readonly<Record<MissMarkKind, 'sliderendmiss' | 'slidertickmiss'>> =
  {
    ignoreMiss: 'sliderendmiss',
    largeTickMiss: 'slidertickmiss',
  };

/**
 * The image a legacy skin shows for the point's hit: lazer maps a missed tail
 * to the image of a hit tail (`sliderpoint10`) and a missed tick, repeat or
 * head to the image of a hit one (`sliderpoint30`).
 */
const HIT_IMAGE: Readonly<Record<MissMarkKind, string>> = {
  ignoreMiss: 'sliderpoint10',
  largeTickMiss: 'sliderpoint30',
};

/**
 * The look from where each image comes from (null: no source has it). A skin
 * or beatmap that has the miss image shows it. A selected skin of version
 * below 2 that has the matching `sliderpoint` image stands for stable's
 * look of the point: it shows no mark when it lacks the miss image, and no
 * other skin is asked. Otherwise the fallback skin's image, if any.
 *
 * The version rule is for the selected skin only. lazer reads no version for
 * a beatmap's own skin elements (`LegacyBeatmapSkin` returns none, which is
 * not below 2), so a beatmap folder with a `sliderpoint` image but no miss
 * image does not withhold the mark.
 */
export function missMarkLook(
  missImage: SkinImageSource | null,
  sliderPointImage: SkinImageSource | null,
  skinVersion: number,
): MissMarkLook {
  if (missImage === 'beatmap' || missImage === 'skin') return 'texture';
  if (skinVersion < 2 && sliderPointImage === 'skin') return 'none';
  return missImage === null ? 'none' : 'texture';
}

/** The look of a mark of `kind` for the skins `skin` resolves. */
export function resolveMissMarkLook(skin: SkinResolver, kind: MissMarkKind): MissMarkLook {
  return missMarkLook(
    skin.animation(MISS_MARK_ELEMENT[kind])[0]?.source ?? null,
    skin.image(HIT_IMAGE[kind])?.source ?? null,
    skin.ini.general.version,
  );
}
