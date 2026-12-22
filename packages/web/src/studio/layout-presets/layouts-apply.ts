/**
 * Putting a layout preset in the project from the Layouts tab: the step it makes, what the user is
 * told of it, and whether new projects start from it.
 */

import { shapeOfLayoutPreset } from '@ord/core';
import type { SkinInfo } from '@ord/core';
import { isShrunkFor, misfitOf, unreadSkinNotes } from '../../layout-presets/fit-preset.ts';
import type { PresetFitter, ShapedParts } from '../../layout-presets/fit-preset.ts';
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
import type { StudioProject } from '../../project/project.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { offerUndo } from '../control/undo-offer.ts';

export interface LayoutsApplySource {
  readonly state: StudioState;
  readonly fitter: PresetFitter;
  prefs(): Prefs;
  applyPrefs(next: Prefs): void;
  toast(message: string, kind?: ToastKind): void;
  /** The skins of the library, as last read. */
  skins(): readonly SkinInfo[];
}

/** What came of applying a layout preset besides the step. */
export interface Applied {
  readonly missingSkin: string | null;
  /** What could not be done as the layout preset has it. */
  readonly notes: readonly string[];
  readonly said: readonly string[];
  /** Its tracks were made smaller for a vertical project. */
  readonly shrunk: boolean;
}

export class LayoutsApply {
  private readonly source: LayoutsApplySource;

  constructor(source: LayoutsApplySource) {
    this.source = source;
  }

  /** Whether `put` can be called now: what it needs of the skins of `preset` is known. */
  isReady(preset: ShapedParts): boolean {
    const { fitter, state, skins } = this.source;
    return fitter.partsFor(preset, state.project.timeline, skins()) !== null;
  }

  /** Waits until `preset` can be put in the project of `work`; false (and the user is told) when that is not open any more. */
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
    } while (!this.isReady(preset));
    return true;
  }

  /**
   * Puts `preset`, which is ready (`isReady`), in the project as the step `label`; `layoutPresetId`
   * is the layout preset the project is then made with (null: it keeps the one it had). Null:
   * nothing was changed, and the user was told why.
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
      layoutPresetId === null ? change : { ...change, layoutPresetId },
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

  /** Tells that the whole layout preset `name` was applied, with what came of it besides; `more` follows the name. */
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
    const size = shrunk ? ', scaled down to 56% and centred' : '';
    const message = [`${text}${size}${more}`, ...said, ...problems].join(' · ');
    const kind = problems.length === 0 ? 'success' : 'warning';
    if (shrunk) offerUndo(this.source.state, message, kind);
    else this.source.toast(message, kind);
  }

  /**
   * Makes the layout preset applied as a whole the one new projects start from, when the switch
   * for it is on (Settings › Playback). One without tracks (a thumbnail's style alone) is no look
   * to start a project from, nor is one for vertical videos: a new project is horizontal.
   */
  remember(id: string, name: string, preset: ShapedParts): void {
    if (preset.parts.tracks === undefined || shapeOfLayoutPreset(preset) === 'vertical') return;
    rememberAppliedLayoutPreset({ id, name });
  }
}
