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
import type { PresetFitter, ShapedParts } from '../../layout-presets/fit-preset.ts';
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
import { UNNAMED_SKIN, nameSkinsAsSaved } from '../../layout-presets/unnamed-skins.ts';
import type { Prefs } from '../../prefs/prefs.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { absentSkin } from '../../skin/absent-skins.ts';

/** What the look is read from. */
export interface LayoutsLookSource {
  readonly state: StudioState;
  readonly layoutPresets: LayoutPresetLibrary;
  /** The player's settings now. */
  prefs(): Prefs;
  /** The skins of the library, as last read. */
  skins(): readonly SkinInfo[];
  readonly fitter: PresetFitter;
  /** What `changesOf` and `status` say is stale: a skin was read. */
  changed(): void;
}

export class LayoutsLook {
  private readonly source: LayoutsLookSource;
  /** The changes last worked out, and what from. */
  private lastChanges: {
    project: object;
    parts: LayoutPresetParts;
    skins: readonly SkinInfo[];
    prefs: string;
    changes: LayoutPresetChange[];
  } | null = null;

  private readonly preparing = new Set<LayoutPresetParts>();
  /** The skins of the library when those of a layout preset were last read, by its parts. */
  private readonly prepared = new WeakMap<LayoutPresetParts, readonly SkinInfo[]>();

  constructor(source: LayoutsLookSource) {
    this.source = source;
  }

  /**
   * The parts of the look as it is now; the time line rules are read back against the layout
   * preset the project is made with (see `rulesBaseOf`). A skin that is away and has no name that
   * is known keeps the one `saved`, what the parts are saved over or compared with, has there.
   */
  nowParts(saved: LayoutPresetParts | null = null): LayoutPresetParts {
    const { project } = this.source.state;
    const prefs = this.source.prefs();
    const { frameMs } = this.source.state.editContext();
    // A layout preset keeps one skin and look: the first playfield clip's (the same clip the
    // gameplay switches are saved from).
    const { skinId } = newPlayfieldSeed(project.timeline, DEFAULT_PLAYFIELD_SEED).look;
    const nameOf = (id: string): string | null =>
      this.source.skins().find((entry) => entry.id === id)?.name ??
      (absentSkin(id)?.state === 'away' ? UNNAMED_SKIN : null);
    const parts = currentParts({
      project,
      prefs,
      skinName: nameOf(skinId),
      skinNameOf: nameOf,
      rules: this.rulesReading(),
      frameMs,
    });
    nameSkinsAsSaved(parts, saved);
    return parts;
  }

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
   * What the look changed of `preset` (a built-in or a saved layout preset), as a project of this
   * shape takes it; nothing until the skins that needs are read (`changed` is called then). Asked for on every redraw (a drag redraws each frame), worked out again only when the project,
   * the parts, the skins or the settings changed.
   */
  changesOf(preset: ShapedParts): LayoutPresetChange[] {
    const { project } = this.source.state;
    const prefs = JSON.stringify(this.source.prefs());
    const { parts } = preset;
    const last = this.lastChanges;
    if (
      last !== null &&
      last.project === project &&
      last.parts === parts &&
      last.skins === this.source.skins() &&
      last.prefs === prefs
    ) {
      return last.changes;
    }
    const { fitter } = this.source;
    const skins = this.source.skins();
    const fitted = fitter.partsFor(preset, project.timeline, skins);
    if (fitted === null || fitted.unreadSkins.length > 0) {
      if (fitted === null || this.prepared.get(parts) !== skins) void this.prepare(preset);
      return [];
    }
    const saved = fitted.parts;
    const changes = layoutPresetChanges(
      partsAsApplied(saved, this.source.prefs()),
      this.nowParts(saved),
      {
        structure: timelineStructure(project.timeline),
        frameMs: this.source.state.editContext().frameMs,
        timeline: project.timeline,
        skinFallback: savedSkinFallback(saved, project.timeline, skins),
        styles: this.source.state.editContext().styles,
      },
    );
    this.lastChanges = { project, parts, skins, prefs, changes };
    return changes;
  }

  private async prepare(preset: ShapedParts): Promise<void> {
    const { parts } = preset;
    if (this.preparing.has(parts)) return;
    this.preparing.add(parts);
    const { fitter, state } = this.source;
    const skins = this.source.skins();
    this.prepared.set(parts, skins);
    try {
      await fitter.prepare(preset, state.project.timeline, skins);
    } catch (error) {
      console.error(error);
      return;
    } finally {
      this.preparing.delete(parts);
    }
    this.source.changed();
  }

  /** The layout preset the project was made with, and what changed since; null when none. */
  applied(): { stored: StoredLayoutPreset; changes: LayoutPresetChange[] } | null {
    const { project } = this.source.state;
    const stored = this.source.layoutPresets.find(project.layoutPresetId);
    if (stored === null) return null;
    return { stored, changes: this.changesOf(stored.layoutPreset) };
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
      modified: builtin !== undefined && this.changesOf(builtin).length > 0,
    };
  }
}
