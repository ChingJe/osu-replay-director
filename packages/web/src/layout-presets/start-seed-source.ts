/**
 * What the playfield and game sound clips of a new project start with, as it is now: asked for
 * whenever a clip is put on a video that has none, and by the reset of the Skin & gameplay section.
 * The library's skins (the layout preset's skin part names one) are read once.
 */

import type { SkinInfo } from '@ord/core';
import type { PlayfieldSeed } from '@ord/core/edit';
import { call } from '../ipc.ts';
import type { Prefs } from '../prefs/prefs.ts';
import { selectedLayoutPreset } from '../prefs/prefs-store.ts';
import type { LayoutPresetLibrary } from './layout-preset-library.ts';
import { startSeedOf } from './start-seed.ts';

type SeedPrefs = Pick<Prefs, 'skinId' | 'playback' | 'showHit300'>;

export class StartSeedSource {
  private skins: readonly SkinInfo[] | null = null;
  private readonly library: Pick<LayoutPresetLibrary, 'loaded' | 'layoutPresets'>;
  private readonly prefs: () => SeedPrefs;

  constructor(
    library: Pick<LayoutPresetLibrary, 'loaded' | 'layoutPresets'>,
    prefs: () => SeedPrefs,
  ) {
    this.library = library;
    this.prefs = prefs;
  }

  /** Reads the library's skins; `then` is called once they are there. */
  load(then?: () => void): void {
    void call('library.listSkins', {}).then(
      (list) => {
        this.skins = list;
        then?.();
      },
      () => undefined,
    );
  }

  /** The seed a new project starts with now (the settings' until the skins are read). */
  seed(): PlayfieldSeed {
    return startSeedOf(
      this.prefs(),
      selectedLayoutPreset(),
      this.library.loaded ? this.library.layoutPresets : null,
      this.skins,
    );
  }
}
