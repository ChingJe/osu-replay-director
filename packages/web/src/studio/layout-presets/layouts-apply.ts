import { kindOfLayoutPreset } from '@ord/core';
import type { MadeChanges, SkinInfo } from '@ord/core';
import {
  LayoutPresetApplyError,
  prefsFromParts,
  projectFromParts,
  skinFromParts,
  withSkinGiven,
} from '../../layout-presets/layout-preset-look.ts';
import { layoutPresetIdOf } from '../../layout-presets/layout-preset-library.ts';
import { lookMadeChanges } from '../../layout-presets/look-changes.ts';
import type { ToastKind } from '../../messages.ts';
import { rememberAppliedLayoutPreset } from '../../prefs/prefs-store.ts';
import type { Prefs } from '../../prefs/prefs.ts';
import { misfitOf } from '../../project/look-fit.ts';
import type { PartsOfKind } from '../../project/look-fit.ts';
import type { StudioProject } from '../../project/project.ts';
import type { StudioState } from '../../project/studio-state.ts';

export interface LayoutsApplySource {
  readonly state: StudioState;
  prefs(): Prefs;
  applyPrefs(next: Prefs): void;
  toast(message: string, kind?: ToastKind): void;
  skins(): readonly SkinInfo[];
}

export interface Applied {
  readonly missingSkin: string | null;
  /** What could not be done as the layout preset has it. */
  readonly notes: readonly string[];
  readonly said: readonly string[];
}

/** The entries of a record whose part `keep` keeps; null when none is left. */
function entriesOf(
  record: MadeChanges | null,
  keep: (part: string) => boolean,
): MadeChanges | null {
  const kept = Object.entries(record ?? {}).filter(([key]) => keep(key.split(':')[0]!));
  return kept.length === 0 ? null : Object.fromEntries(kept);
}

export class LayoutsApply {
  private readonly source: LayoutsApplySource;

  constructor(source: LayoutsApplySource) {
    this.source = source;
  }

  /**
   * Null: nothing was changed, and the user was told why. With `layoutPresetId` null the project
   * keeps the one it has.
   */
  put(preset: PartsOfKind, layoutPresetId: string | null, label: string): Applied | null {
    const { state, toast } = this.source;
    const skins = this.source.skins();
    const misfit = misfitOf(preset, state.project.timeline);
    if (misfit !== null) {
      toast(misfit, 'error');
      return null;
    }
    const { parts } = preset;
    const prefs = this.source.prefs();
    const notes: string[] = [];
    const said: string[] = [];
    // The skin goes in first: the tracks are checked with the skins the project has in the end.
    const skin = skinFromParts(parts, skins);
    const given = skin === null ? {} : withSkinGiven(state.project, skin.skin);
    let project: Partial<StudioProject>;
    try {
      project = projectFromParts(
        parts,
        { ...state.project, ...given },
        prefs,
        state.editContext(),
        (message) => notes.push(message),
        (message) => said.push(message),
        skins,
      );
    } catch (error) {
      if (!(error instanceof LayoutPresetApplyError)) throw error;
      toast(error.message, 'error');
      return null;
    }
    const change: Partial<StudioProject> = {
      ...given,
      ...project,
      ...(layoutPresetId === null ? {} : { layoutPresetId }),
    };
    const next = prefsFromParts(parts, prefs);
    if (layoutPresetId !== null && state.project.timeline.shape === 'vertical') {
      // Applying moves no clip: a later start stays. Anything else left different is still listed.
      const left = this.leftDifferent(preset, { ...state.project, ...change }, next);
      change.madeChanges = entriesOf(left, (part) => part === 'tracks');
    } else if (state.project.madeChanges) {
      // A whole layout preset gives every part; some parts leave the others as they were made.
      const others = (part: string): boolean => !Object.hasOwn(preset.parts, part);
      change.madeChanges =
        layoutPresetId === null ? entriesOf(state.project.madeChanges, others) : null;
    }
    const made = state.commit(change, label);
    if (!made.ok) {
      toast(made.reason, 'error');
      return null;
    }
    if (next !== prefs) this.source.applyPrefs(next);
    return { missingSkin: skin?.missingSkin ?? null, notes, said };
  }

  private leftDifferent(
    preset: PartsOfKind,
    project: StudioProject,
    prefs: Prefs,
  ): MadeChanges | null {
    return lookMadeChanges(preset.parts, {
      project,
      prefs,
      skins: this.source.skins(),
      context: this.source.state.editContext(),
      layoutPresets: {
        find: (id) => (layoutPresetIdOf(id) === null ? null : { layoutPreset: preset }),
      },
    });
  }

  tellWhole(name: string, applied: Applied, more = ''): void {
    this.tell(`Applied ${name}`, applied, more);
  }

  tellParts(name: string, count: number, applied: Applied): void {
    this.tell(`Applied ${count} part${count === 1 ? '' : 's'} of ${name}`, applied);
  }

  private tell(text: string, { missingSkin, notes, said }: Applied, more = ''): void {
    const problems = [
      ...(missingSkin === null ? [] : [`the skin “${missingSkin}” is not in the library`]),
      ...notes,
    ];
    const message = [`${text}${more}`, ...said, ...problems].join(' · ');
    this.source.toast(message, problems.length === 0 ? 'success' : 'warning');
  }

  /** No project starts from a look without tracks, and none of two plays from what is applied. */
  remember(id: string, name: string, preset: PartsOfKind): void {
    const { shape, plays } = kindOfLayoutPreset(preset);
    if (preset.parts.tracks === undefined || plays === 2) return;
    rememberAppliedLayoutPreset({ id, name }, shape);
  }
}
