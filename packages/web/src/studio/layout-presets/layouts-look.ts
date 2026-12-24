/**
 * What the Layouts tab knows of the look the project has and of the layout preset it was made
 * with: the parts of the look as it is now, what changed of a layout preset's parts since (asked
 * for on every redraw, a drag redraws each frame, so worked out again only when something it reads
 * changed), the layout preset the project was made with, and the name and "Modified" mark the
 * tab's header shows.
 */

import { builtinLayoutPresetById } from '@ord/core';
import type {
  LayoutPresetChange,
  LayoutPresetParts,
  SceneKind,
  SkinInfo,
  StoredLayoutPreset,
} from '@ord/core';
import type { PresetFitter } from '../../layout-presets/fit-preset.ts';
import { layoutPresetIdOf } from '../../layout-presets/layout-preset-library.ts';
import type { LayoutPresetLibrary } from '../../layout-presets/layout-preset-library.ts';
import { rulesBaseOf, shortenedCards } from '../../layout-presets/layout-preset-look.ts';
import { lookChanges, nowPartsOf } from '../../layout-presets/look-changes.ts';
import type { ComparedLookSource } from '../../layout-presets/look-changes.ts';
import type { Prefs } from '../../prefs/prefs.ts';
import type { ShapedParts } from '../../project/look-fit.ts';
import type { StudioState } from '../../project/studio-state.ts';

/** What the look is read from. */
export interface LayoutsLookSource {
  readonly state: StudioState;
  readonly layoutPresets: LayoutPresetLibrary;
  /** The player's settings now. */
  prefs(): Prefs;
  /** The skins of the library, as last read. */
  skins(): readonly SkinInfo[];
  readonly fitter: PresetFitter;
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

  /** See `nowPartsOf`. */
  nowParts(saved: LayoutPresetParts | null = null): LayoutPresetParts {
    return nowPartsOf(this.compared(), saved);
  }

  shortenedCards(): SceneKind[] {
    const { project } = this.source.state;
    return shortenedCards({
      project,
      rules: {
        base: rulesBaseOf(project, this.source.layoutPresets, this.source.prefs()),
        failed: this.source.state.editContext().facts.play.failTime !== null,
      },
    });
  }

  private compared(): ComparedLookSource {
    const { state, layoutPresets } = this.source;
    return {
      project: state.project,
      prefs: this.source.prefs(),
      skins: this.source.skins(),
      context: state.editContext(),
      layoutPresets,
    };
  }

  /**
   * None until the skins it reads are read. Asked for on every redraw (a drag redraws each frame),
   * so worked out again only when the project, the parts, the skins or the settings changed.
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
    const changes = lookChanges(fitted.parts, this.compared());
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
