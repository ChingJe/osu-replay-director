import { shapeOfLayoutPreset } from '@ord/core';
import type { SkinInfo } from '@ord/core';
import { shapeOf } from '@ord/core/edit';
import type { PresetFitter } from '../../layout-presets/fit-preset.ts';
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
import { isShrunkFor, misfitOf, unreadSkinNotes } from '../../project/look-fit.ts';
import type { FittedParts, ShapedParts } from '../../project/look-fit.ts';
import type { StudioProject } from '../../project/project.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { offerUndo } from '../control/undo-offer.ts';

export interface LayoutsApplySource {
  readonly state: StudioState;
  readonly fitter: PresetFitter;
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
  readonly shrunk: boolean;
}

const SHRUNK = ', scaled down to 56% and centred';

export function tellFolderShrunk(state: StudioState, name: string, notes: readonly string[]): void {
  const message = [`“${name}” applied${SHRUNK}`, ...notes].join(' · ');
  offerUndo(state, message, notes.length === 0 ? 'success' : 'warning');
}

export class LayoutsApply {
  private readonly source: LayoutsApplySource;

  constructor(source: LayoutsApplySource) {
    this.source = source;
  }

  /** Null when the skins it reads were not asked for yet. */
  private fitted(preset: ShapedParts): FittedParts | null {
    const { fitter, state, skins } = this.source;
    return fitter.partsFor(preset, state.project.timeline, skins());
  }

  /** False also when a skin could not be read: `whenReady` asks for it again. */
  isReady(preset: ShapedParts): boolean {
    return this.fitted(preset)?.unreadSkins.length === 0;
  }

  /** False when the project of `work` is not open any more; the user is told then. */
  async whenReady(
    preset: ShapedParts,
    work: LaterEdit,
    name: string,
    done?: 'imported',
  ): Promise<boolean> {
    const { fitter, state, skins, toast } = this.source;
    do {
      await fitter.prepare(preset, state.project.timeline, skins());
      if (!(await mayApply(work, name, toast, done))) return false;
      // An edit made meanwhile may have given the project another skin.
    } while (this.fitted(preset) === null);
    return true;
  }

  /**
   * Null: nothing was changed, and the user was told why. With `layoutPresetId` null the project
   * keeps the one it has.
   */
  put(preset: ShapedParts, layoutPresetId: string | null, label: string): Applied | null {
    const { state, fitter, toast } = this.source;
    const skins = this.source.skins();
    const { timeline } = state.project;
    const misfit = misfitOf(preset, timeline);
    if (misfit !== null) {
      toast(misfit, 'error');
      return null;
    }
    const fitted = fitter.partsFor(preset, timeline, skins);
    if (fitted === null) throw new Error('The skins of the layout preset were not read.');
    const { parts } = fitted;
    const prefs = this.source.prefs();
    const notes = unreadSkinNotes(fitted);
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
    if (change.timeline !== undefined) {
      change.timeline = fitter.withPictures(parts.tracks, change.timeline);
    }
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
    const shrunk = parts.tracks !== undefined && isShrunkFor(preset, timeline);
    return { missingSkin: skin?.missingSkin ?? null, notes, said, shrunk };
  }

  tellWhole(name: string, applied: Applied, more = ''): void {
    this.tell(applied.shrunk ? `“${name}” applied` : `Applied ${name}`, applied, more);
  }

  tellParts(name: string, count: number, applied: Applied): void {
    this.tell(`Applied ${count} part${count === 1 ? '' : 's'} of ${name}`, applied);
  }

  private tell(text: string, { missingSkin, notes, said, shrunk }: Applied, more = ''): void {
    const problems = [
      ...(missingSkin === null ? [] : [`the skin “${missingSkin}” is not in the library`]),
      ...notes,
    ];
    const size = shrunk ? SHRUNK : '';
    const message = [`${text}${size}${more}`, ...said, ...problems].join(' · ');
    const kind = problems.length === 0 ? 'success' : 'warning';
    if (shrunk) offerUndo(this.source.state, message, kind);
    else this.source.toast(message, kind);
  }

  /** No project starts from a look without tracks, and one that was made smaller is for no vertical version. */
  remember(id: string, name: string, preset: ShapedParts): void {
    const shape = shapeOfLayoutPreset(preset);
    const own = shape === shapeOf(this.source.state.project.timeline);
    if (preset.parts.tracks !== undefined && own) rememberAppliedLayoutPreset({ id, name }, shape);
  }
}
