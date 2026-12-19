/**
 * What the playfield and game sound clips of a new project start with, as it is now: asked for
 * whenever a clip is put on a video that has none, and by the reset of the Skin & gameplay section;
 * with the intro skip and the thumbnail, before a project has started (`look`).
 * The library's skins (the layout preset's skin part names one) are read once. The layout preset
 * chosen for new projects is read from the library as a new project reads it (`startOf` in
 * project-start.ts), and that read decides: a preset the list names but whose file cannot be read
 * gives what the project then starts with, the default look. The project's start can take the
 * same read ({@link StartSeedSource.read}), so that the two cannot differ.
 */

import type { LayoutPreset, SkinInfo, StoredLayoutPreset } from '@ord/core';
import type { PlayfieldSeed } from '@ord/core/edit';
import { call } from '../ipc.ts';
import type { Prefs } from '../prefs/prefs.ts';
import { selectedLayoutPreset } from '../prefs/prefs-store.ts';
import { layoutPresetIdOf, readLayoutPreset } from './layout-preset-library.ts';
import type { LayoutPresetLibrary } from './layout-preset-library.ts';
import { startLookOf, startSeedOf } from './start-seed.ts';
import type { StartLook, StartLookSource } from './start-seed.ts';

type SeedPrefs = Pick<Prefs, 'skinId' | 'playback' | 'showHit300' | 'export'>;

/** A read of a layout preset of the library, made for the list as it was then. */
interface PresetRead {
  readonly id: string;
  readonly list: readonly StoredLayoutPreset[];
  readonly read: Promise<LayoutPreset | null>;
  /** Made after every other read so far: a read settled later than a newer one is not kept. */
  readonly order: number;
  /** Whether it failed (a file that is gone is no failure: it gives null). */
  failed: boolean;
}

/** What the last read of a layout preset to settle gave (null: gone, or it failed). */
interface PresetOutcome {
  readonly id: string;
  readonly order: number;
  readonly layoutPreset: LayoutPreset | null;
}

export class StartSeedSource implements StartLookSource {
  private skins: readonly SkinInfo[] | null = null;
  private readonly library: Pick<LayoutPresetLibrary, 'loaded' | 'layoutPresets'>;
  private readonly prefs: () => SeedPrefs;
  private readonly source: (id: string) => Promise<LayoutPreset | null>;
  /** The last read of the layout preset chosen. */
  private chosen: PresetRead | null = null;
  /** What the newest read that has settled gave. */
  private settled: PresetOutcome | null = null;
  /** How many reads were made (the order of the next). */
  private reads = 0;

  /** `source` reads a layout preset of the library (`readLayoutPreset`). */
  constructor(
    library: Pick<LayoutPresetLibrary, 'loaded' | 'layoutPresets'>,
    prefs: () => SeedPrefs,
    source: (id: string) => Promise<LayoutPreset | null> = readLayoutPreset,
  ) {
    this.library = library;
    this.prefs = prefs;
    this.source = source;
  }

  /**
   * Reads the library's skins and the layout preset chosen; `then` is called as each of the two
   * settles (the skins listed, the layout preset read or not), and the promise resolves once both
   * have.
   */
  async load(then?: () => void): Promise<void> {
    const skins = call('library.listSkins', {}).then(
      (list) => {
        this.skins = list;
      },
      () => undefined,
    );
    const id = layoutPresetIdOf(selectedLayoutPreset()?.id ?? null);
    const chosen = id === null ? null : this.read(id).catch(() => null);
    await Promise.all([skins.then(then), chosen?.then(then)]);
  }

  /**
   * Reads the library's layout preset `id` (a `LayoutPresetSource`): once while the library lists
   * the same layout presets, so that a project's start and what is reported before it share it.
   * A read that failed is made again.
   */
  read(id: string): Promise<LayoutPreset | null> {
    return this.readOf(id, true).read;
  }

  /** The read of `id` for the list now; one that failed is made again when `again` says so. */
  private readOf(id: string, again: boolean): PresetRead {
    const list = this.library.layoutPresets;
    const last = this.chosen;
    if (last !== null && last.id === id && last.list === list && !(again && last.failed)) {
      return last;
    }
    const made: PresetRead = {
      id,
      list,
      read: this.source(id),
      order: ++this.reads,
      failed: false,
    };
    made.read.then(
      (layoutPreset) => this.settle(made, layoutPreset),
      () => {
        made.failed = true;
        this.settle(made, null);
      },
    );
    this.chosen = made;
    return made;
  }

  private settle(made: PresetRead, layoutPreset: LayoutPreset | null): void {
    if (this.settled !== null && this.settled.order > made.order) return;
    this.settled = { id: made.id, order: made.order, layoutPreset };
  }

  /** The seed a new project starts with now (the settings' until the skins are read). */
  seed(): PlayfieldSeed {
    return startSeedOf(this.prefs(), selectedLayoutPreset(), this.presets(), this.skins);
  }

  /** What a new project starts with now, of what is known before it has started (see `StartLook`). */
  look(): StartLook {
    return startLookOf(this.prefs(), selectedLayoutPreset(), this.presets(), this.skins);
  }

  /**
   * The layout presets a start look is made from: for a layout preset of the library that is
   * chosen, the one the last read of it to settle gave (none when it could not be read), also
   * while it is read again for a list that changed; until one has settled, as listed; null while
   * the list is not read either.
   */
  private presets(): readonly StoredLayoutPreset[] | null {
    const listed = this.library.loaded ? this.library.layoutPresets : null;
    const id = layoutPresetIdOf(selectedLayoutPreset()?.id ?? null);
    if (id === null) return listed;
    // Asked for whenever an edit is made: the read is made once for a list, a failed one is not
    // made again here (the start and `load` make it again).
    this.readOf(id, false);
    const settled = this.settled;
    if (settled === null || settled.id !== id) return listed;
    const { layoutPreset } = settled;
    return layoutPreset === null ? [] : [{ id, modifiedAt: 0, layoutPreset }];
  }
}
