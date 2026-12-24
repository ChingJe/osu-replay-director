import { shapeOfLayoutPreset } from '@ord/core';
import type { SkinInfo } from '@ord/core';
import {
  LayoutPresetApplyError,
  prefsFromParts,
  projectFromParts,
  skinFromParts,
  withSkinGiven,
} from '../../layout-presets/layout-preset-look.ts';
import type { ToastKind } from '../../messages.ts';
import { rememberAppliedLayoutPreset } from '../../prefs/prefs-store.ts';
import type { Prefs } from '../../prefs/prefs.ts';
import { mayApply } from '../../project/later-edit.ts';
import type { LaterEdit } from '../../project/later-edit.ts';
import { misfitOf } from '../../project/look-fit.ts';
import type { ShapedParts } from '../../project/look-fit.ts';
import type { StudioProject } from '../../project/project.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { offerUndo } from '../control/undo-offer.ts';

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

export function tellFolderShrunk(state: StudioState, name: string, notes: readonly string[]): void {
  const message = [`“${name}” applied, scaled down to 56% and centred`, ...notes].join(' · ');
  offerUndo(state, message, notes.length === 0 ? 'success' : 'warning');
}

export class LayoutsApply {
  private readonly source: LayoutsApplySource;

  constructor(source: LayoutsApplySource) {
    this.source = source;
  }

  /** False when the project of `work` is not open any more; the user is told then. */
  whenReady(work: LaterEdit, name: string, done?: 'imported'): Promise<boolean> {
    return mayApply(work, name, this.source.toast, done);
  }

  /**
   * Null: nothing was changed, and the user was told why. With `layoutPresetId` null the project
   * keeps the one it has.
   */
  put(preset: ShapedParts, layoutPresetId: string | null, label: string): Applied | null {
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
    const change: Partial<StudioProject> = { ...given, ...project };
    const made = state.commit(
      {
        ...change,
        ...(layoutPresetId === null ? {} : { layoutPresetId }),
        // The look is the layout preset's now: what was there when the project was made is gone.
        ...(state.project.madeChanges && { madeChanges: null }),
      },
      label,
    );
    if (!made.ok) {
      toast(made.reason, 'error');
      return null;
    }
    const next = prefsFromParts(parts, prefs);
    if (next !== prefs) this.source.applyPrefs(next);
    return { missingSkin: skin?.missingSkin ?? null, notes, said };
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

  /** No project starts from a look without tracks. */
  remember(id: string, name: string, preset: ShapedParts): void {
    if (preset.parts.tracks === undefined) return;
    rememberAppliedLayoutPreset({ id, name }, shapeOfLayoutPreset(preset));
  }
}
