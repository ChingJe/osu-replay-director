/**
 * What the playfield and game sound clips of a new project start with: the skin part of the layout
 * preset new projects start from when it has one (a skin the library lacks is the default skin with
 * the layout preset's gameplay look, as a new project is made), else the settings' skin and gameplay look. The studio's reset of the Skin & gameplay section goes back to
 * this. Pure.
 */

import type { SkinInfo, StoredLayoutPreset } from '@ord/core';
import type { PlayfieldSeed } from '@ord/core/edit';
import { playfieldSeed } from '../prefs/gameplay-look.ts';
import type { SelectedLayoutPreset } from '../prefs/prefs-store.ts';
import type { Prefs } from '../prefs/prefs.ts';
import { layoutPresetKey } from './layout-preset-library.ts';
import { skinFromParts } from './layout-preset-look.ts';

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
  const settings = playfieldSeed(prefs);
  if (selected === null || presets === null || skins === null) return settings;
  const chosen = presets.find((stored) => layoutPresetKey(stored.id) === selected.id);
  if (chosen === undefined) return settings;
  const given = skinFromParts(chosen.layoutPreset.parts, skins);
  // A skin the library lacks is the default skin with the layout preset's gameplay look, as a new
  // project is made.
  return given === null ? settings : given.skin.seed;
}
