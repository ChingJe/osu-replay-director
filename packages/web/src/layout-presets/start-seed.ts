/**
 * What the playfield and game sound clips of a new project start with: the skin part of the layout
 * preset new projects start from when it has one (a skin the library lacks is the default skin
 * with the layout preset's gameplay look, as a new project is made), else the settings' skin and
 * gameplay look. The studio's reset of the Skin & gameplay section goes back to this. With it, the
 * intro skip and the thumbnail a new project starts with: what a project host reports before its
 * project has started. Pure.
 */

import type { SkinInfo, StoredLayoutPreset, ThumbnailDesign } from '@ord/core';
import type { PlayfieldSeed } from '@ord/core/edit';
import { playfieldSeed } from '../prefs/gameplay-look.ts';
import type { SelectedLayoutPreset } from '../prefs/prefs-store.ts';
import type { Prefs } from '../prefs/prefs.ts';
import { layoutPresetKey } from './layout-preset-library.ts';
import { skinFromParts } from './layout-preset-look.ts';
import type { SkinGiven } from './layout-preset-look.ts';
import { startThumbnailOf } from './start-thumbnail.ts';

/** What a new project starts with now, of what is known of it before it has started. */
export interface StartLook {
  /** What its playfield and game sound clips start with. */
  readonly seed: PlayfieldSeed;
  readonly skipIntro: boolean;
  /** Made when first read, once: most readers of a start look want only the seed and intro skip. */
  readonly thumbnail: ThumbnailDesign;
}

/**
 * Where a project host takes what a new project starts with now. The seed alone is cheap, asked for
 * whenever an edit is made; the whole look also makes the thumbnail.
 */
export interface StartLookSource {
  seed(): PlayfieldSeed;
  look(): StartLook;
}

/** The skin and gameplay look a new project starts with (see {@link startSeedOf}). */
function startSkinOf(
  prefs: Pick<Prefs, 'skinId' | 'playback' | 'showHit300'>,
  selected: SelectedLayoutPreset | null,
  presets: readonly StoredLayoutPreset[] | null,
  skins: readonly SkinInfo[] | null,
): SkinGiven {
  const settings = { seed: playfieldSeed(prefs), skipIntro: prefs.playback.skipIntro };
  if (selected === null || presets === null || skins === null) return settings;
  const chosen = presets.find((stored) => layoutPresetKey(stored.id) === selected.id);
  if (chosen === undefined) return settings;
  const given = skinFromParts(chosen.layoutPreset.parts, skins);
  // A skin the library lacks is the default skin with the layout preset's gameplay look, as a new
  // project is made.
  return given === null ? settings : given.skin;
}

/**
 * The seed a new project's clips start with, for the settings `prefs` and the layout preset
 * `selected` that new projects start from (null: none). `presets` are the user's layout presets and
 * `skins` the library's skins, null while they are not read: the settings' values are the answer
 * until they are.
 */
export function startSeedOf(
  prefs: Pick<Prefs, 'skinId' | 'playback' | 'showHit300'>,
  selected: SelectedLayoutPreset | null,
  presets: readonly StoredLayoutPreset[] | null,
  skins: readonly SkinInfo[] | null,
): PlayfieldSeed {
  return startSkinOf(prefs, selected, presets, skins).seed;
}

/**
 * {@link startSeedOf} with the intro skip that goes with it and the thumbnail a new project starts
 * with (see `startThumbnailOf`), from the same settings, choice, layout presets and skins.
 */
export function startLookOf(
  prefs: Pick<Prefs, 'skinId' | 'playback' | 'showHit300' | 'export'>,
  selected: SelectedLayoutPreset | null,
  presets: readonly StoredLayoutPreset[] | null,
  skins: readonly SkinInfo[] | null,
): StartLook {
  const { seed, skipIntro } = startSkinOf(prefs, selected, presets, skins);
  let thumbnail: ThumbnailDesign | undefined;
  return {
    seed,
    skipIntro,
    get thumbnail() {
      thumbnail ??= startThumbnailOf(selected, presets, skins, prefs.export.accent);
      return thumbnail;
    },
  };
}
