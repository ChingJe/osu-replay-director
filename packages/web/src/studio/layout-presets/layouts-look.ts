/**
 * What the Layouts tab knows of the look the project has and of the layout preset it was made
 * with: the parts of the look as it is now, what changed of a layout preset's parts since (asked
 * for on every redraw, a drag redraws each frame, so worked out again only when something it reads
 * changed), the layout preset the project was made with, and the name and "Modified" mark the
 * tab's header shows.
 */

import { builtinLayoutPresetById, layoutPresetChanges } from '@ord/core';
import { DEFAULT_PLAYFIELD_SEED, newPlayfieldSeed, timelineStructure } from '@ord/core/edit';
import type {
  LayoutPresetChange,
  LayoutPresetParts,
  SceneKind,
  SkinInfo,
  StoredLayoutPreset,
} from '@ord/core';
import { layoutPresetIdOf } from '../../layout-presets/layout-preset-library.ts';
import type { LayoutPresetLibrary } from '../../layout-presets/layout-preset-library.ts';
import {
  currentParts,
  partsAsApplied,
  rulesBaseOf,
  shortenedCards,
} from '../../layout-presets/layout-preset-look.ts';
import type { RulesReading } from '../../layout-presets/layout-preset-look.ts';
import { savedSkinFallback } from '../../layout-presets/saved-skin-fallback.ts';
import type { Prefs } from '../../prefs/prefs.ts';
import type { StudioState } from '../../project/studio-state.ts';

/** What the look is read from. */
export interface LayoutsLookSource {
  readonly state: StudioState;
  readonly layoutPresets: LayoutPresetLibrary;
  /** The player's settings now. */
  prefs(): Prefs;
  /** The skins of the library, as last read. */
  skins(): readonly SkinInfo[];
}

export class LayoutsLook {
  private readonly source: LayoutsLookSource;
  /** The changes last worked out, and what from. */
  private lastChanges: {
    project: object;
    saved: LayoutPresetParts;
    skins: readonly SkinInfo[];
    prefs: string;
    changes: LayoutPresetChange[];
  } | null = null;

  constructor(source: LayoutsLookSource) {
    this.source = source;
  }

  /**
   * The parts of the look as it is now; the time line rules are read back against the layout
   * preset the project is made with (see `rulesBaseOf`).
   */
  nowParts(): LayoutPresetParts {
    const { project } = this.source.state;
    const prefs = this.source.prefs();
    const { frameMs } = this.source.state.editContext();
    // A layout preset keeps one skin and look: the first playfield clip's (the same clip the
    // gameplay switches are saved from).
    const { skinId } = newPlayfieldSeed(project.timeline, DEFAULT_PLAYFIELD_SEED).look;
    const skin = this.source.skins().find((entry) => entry.id === skinId);
    return currentParts({
      project,
      prefs,
      skinName: skin?.name ?? null,
      skinNameOf: (id) => this.source.skins().find((entry) => entry.id === id)?.name ?? null,
      rules: this.rulesReading(),
      frameMs,
    });
  }

  /** The cards {@link nowParts} has shorter than the project. */
  shortenedCards(): SceneKind[] {
    return shortenedCards({ project: this.source.state.project, rules: this.rulesReading() });
  }

  private rulesReading(): RulesReading {
    const { project } = this.source.state;
    return {
      base: rulesBaseOf(project, this.source.layoutPresets, this.source.prefs()),
      failed: this.source.state.editContext().facts.play.failTime !== null,
    };
  }

  /**
   * What the look changed of `saved` (the parts of a built-in preset or a saved layout preset):
   * asked for on every redraw (a drag redraws each frame), worked out again only when the project,
   * the parts, the skins or the settings changed.
   */
  changesOf(saved: LayoutPresetParts): LayoutPresetChange[] {
    const { project } = this.source.state;
    const prefs = JSON.stringify(this.source.prefs());
    const last = this.lastChanges;
    if (
      last !== null &&
      last.project === project &&
      last.saved === saved &&
      last.skins === this.source.skins() &&
      last.prefs === prefs
    ) {
      return last.changes;
    }
    const changes = layoutPresetChanges(
      partsAsApplied(saved, this.source.prefs()),
      this.nowParts(),
      {
        structure: timelineStructure(project.timeline),
        frameMs: this.source.state.editContext().frameMs,
        timeline: project.timeline,
        skinFallback: savedSkinFallback(saved, project.timeline, this.source.skins()),
        styles: this.source.state.editContext().styles,
      },
    );
    this.lastChanges = { project, saved, skins: this.source.skins(), prefs, changes };
    return changes;
  }

  /** The layout preset the project was made with, and what changed since; null when none. */
  applied(): { stored: StoredLayoutPreset; changes: LayoutPresetChange[] } | null {
    const { project } = this.source.state;
    const stored = this.source.layoutPresets.find(project.layoutPresetId);
    if (stored === null) return null;
    return { stored, changes: this.changesOf(stored.layoutPreset.parts) };
  }

  /**
   * Whether the layout preset the project was made with is not in the library (deleted, or not
   * readable), once the library was read: until then it is not known.
   */
  layoutPresetGone(): boolean {
    const { layoutPresetId } = this.source.state.project;
    const { layoutPresets } = this.source;
    return (
      layoutPresetIdOf(layoutPresetId) !== null &&
      layoutPresets.loaded &&
      layoutPresets.find(layoutPresetId) === null
    );
  }

  /** The name of the built-in or saved layout preset the look started from, and whether it changed since. */
  status(): { name: string | null; modified: boolean } {
    const { layoutPresetId } = this.source.state.project;
    if (this.layoutPresetGone()) return { name: 'Layout preset not available', modified: false };
    const applied = this.applied();
    if (applied !== null) {
      return {
        name: applied.stored.layoutPreset.manifest.name,
        modified: applied.changes.length > 0,
      };
    }
    const builtin = builtinLayoutPresetById(layoutPresetId);
    return {
      name: builtin?.name ?? null,
      modified: builtin !== undefined && this.changesOf(builtin.parts).length > 0,
    };
  }
}
