/**
 * The Layouts tab of the studio's library: whole looks in one click. The built-in layout presets
 * come first, then the user's (kept in the library, each with a thumbnail of its tracks, its
 * name, when it was saved and by whom, and a menu to rename, duplicate, export or delete it). The
 * look can be saved as a new layout preset, and `.ordlayout` files imported (picked, or dropped
 * on the library), with a preview before anything is written.
 *
 * A project made with a layout preset shows "Modified" once its look differs from that layout
 * preset, and a box (see `layouts-modified.ts`) lists what changed, to save it to the layout
 * preset, save it as a new one, or go back. A layout preset is only a starting point: the project
 * keeps its own look, so deleting the layout preset changes nothing in it; the tab then says the
 * layout preset is gone and saving offers a new one.
 */

import {
  BUILTIN_LAYOUT_PRESETS,
  LAYOUT_PRESET_FILE_EXTENSION,
  LAYOUT_PRESET_PARTS,
  layoutPresetChanges,
  layoutPresetWithParts,
} from '@ord/core';
import { DEFAULT_PLAYFIELD_SEED, newPlayfieldSeed, timelineStructure } from '@ord/core/edit';
import type {
  LayoutPreset,
  LayoutPresetAsset,
  LayoutPresetChange,
  LayoutPresetImportPreview,
  LayoutPresetParts,
  SkinInfo,
  StoredLayoutPreset,
} from '@ord/core';
import { el } from '../../dom.ts';
import { bin } from '../library/bin.ts';
import type { BinState } from '../library/bin.ts';
import { call, dropLayoutPresetFile } from '../../ipc.ts';
import { refreshStylePacks } from '../style/style-packs.ts';
import { describeError } from '../../messages.ts';
import { formatReplayDate } from '../../library/replay-model.ts';
import type { Prefs } from '../../prefs/prefs.ts';
import { openImportDialog } from '../../layout-presets-ui/import-dialog.ts';
import type { ImportChoice } from '../../layout-presets-ui/import-dialog.ts';
import {
  askLayoutPresetName,
  openApplyDialog,
  openExportDialog,
} from '../../layout-presets-ui/layout-preset-dialogs.ts';
import { layoutPresetIdOf, layoutPresetKey } from '../../layout-presets/layout-preset-library.ts';
import type { LayoutPresetLibrary } from '../../layout-presets/layout-preset-library.ts';
import { savedSkinFallback } from '../../layout-presets/saved-skin-fallback.ts';
import {
  currentParts,
  newLayoutPreset,
  partsAsApplied,
  prefsFromParts,
  skinFromParts,
  withSkinGiven,
  layoutPresetSavedTo,
  followingSaved,
  projectFromParts,
  rulesBaseOf,
  LayoutPresetApplyError,
} from '../../layout-presets/layout-preset-look.ts';
import { chooseLookToSave } from '../../layout-presets-ui/save-look.ts';
import { attachDropdown } from '../../ui/dropdown.ts';
import { icon } from '../../ui/icons.ts';
import type { ToastKind } from '../../messages.ts';
import { layoutPresetAssets, refreshAssets } from '../../assets/asset-catalogue.ts';
import { deleteLayoutPreset } from './layout-delete.ts';
import {
  onStartLayoutPresetChanged,
  rememberAppliedLayoutPreset,
  selectedLayoutPreset,
} from '../../prefs/prefs-store.ts';
import { layoutPresetFallbacks } from '../../project/project.ts';
import type { StudioProject } from '../../project/project.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { startMark } from './start-mark.ts';
import { modifiedBox, unavailableBox } from './layouts-modified.ts';
import { layoutThumb } from './thumbs.ts';

export interface LayoutsTabConfig {
  readonly state: StudioState;
  readonly layoutPresets: LayoutPresetLibrary;
  /** Where the folded sections of the library panel are kept. */
  readonly bins: BinState;
  /** The player's settings now. */
  prefs(): Prefs;
  /** Applies settings a layout preset gives (the playback loads again when the skin or look change). */
  applyPrefs(next: Prefs): void;
  toast(message: string, kind?: ToastKind): void;
  /** The tab's content is stale (the layout presets or the skins were read again). */
  changed(): void;
}

export class LayoutsTab {
  private readonly config: LayoutsTabConfig;
  private readonly stopLayoutPresets: () => void;
  private readonly stopStart: () => void;
  private skins: readonly SkinInfo[] = [];
  private appVersion = '0.0.0';
  /** The changes last worked out, and what from. */
  private lastChanges: {
    project: object;
    /** The parts the look is compared with (a built-in preset's, or a saved layout preset's). */
    saved: LayoutPresetParts;
    skins: readonly SkinInfo[];
    prefs: string;
    changes: LayoutPresetChange[];
  } | null = null;

  constructor(config: LayoutsTabConfig) {
    this.config = config;
    this.stopLayoutPresets = config.layoutPresets.subscribe(() => config.changed());
    // The row that new projects start from carries a mark: drawn again when it changes, also in
    // the settings.
    this.stopStart = onStartLayoutPresetChanged(() => config.changed());
    this.skinsRead = this.readSkins();
    call('app.info', {}).then(
      (info) => (this.appVersion = info.version),
      () => {},
    );
  }

  /** Stops following the layout preset library. */
  dispose(): void {
    this.stopLayoutPresets();
    this.stopStart();
  }

  /** The first reading of the library's skins: what a layout preset is saved after, to name the skins of the clips' mod icons. */
  private readonly skinsRead: Promise<void>;

  private async readSkins(): Promise<void> {
    try {
      this.skins = await call('library.listSkins', {});
      this.config.changed();
    } catch {
      // Without the list, a new layout preset is saved without a skin until it can be read (saving to
      // a layout preset keeps the skin it has).
    }
  }

  /**
   * The parts of the look as it is now. The time line rules are read back against the layout
   * preset the project is made with (see `rulesBaseOf`), so what the project cannot say is saved,
   * and compared, as that layout preset has it.
   */
  private nowParts(): LayoutPresetParts {
    const { project } = this.config.state;
    const prefs = this.config.prefs();
    const { facts, frameMs } = this.config.state.editContext();
    // A layout preset keeps one skin and look: the first playfield clip's (the same clip the
    // gameplay switches are saved from).
    const { skinId } = newPlayfieldSeed(project.timeline, DEFAULT_PLAYFIELD_SEED).look;
    const skin = this.skins.find((entry) => entry.id === skinId);
    return currentParts({
      project,
      prefs,
      skinName: skin?.name ?? null,
      skinNameOf: (id) => this.skins.find((entry) => entry.id === id)?.name ?? null,
      rules: {
        base: rulesBaseOf(project, this.config.layoutPresets, prefs),
        failed: facts.play.failTime !== null,
      },
      frameMs,
    });
  }

  /**
   * What the look changed of `saved` (the parts of a built-in preset or a saved layout preset):
   * asked for on every redraw (a drag redraws each frame), worked out again only when the project,
   * the parts, the skins or the settings changed.
   */
  private changesOf(saved: LayoutPresetParts): LayoutPresetChange[] {
    const { project } = this.config.state;
    const prefs = JSON.stringify(this.config.prefs());
    const last = this.lastChanges;
    if (
      last !== null &&
      last.project === project &&
      last.saved === saved &&
      last.skins === this.skins &&
      last.prefs === prefs
    ) {
      return last.changes;
    }
    const changes = layoutPresetChanges(
      partsAsApplied(saved, this.config.prefs()),
      this.nowParts(),
      {
        structure: timelineStructure(project.timeline),
        frameMs: this.config.state.editContext().frameMs,
        timeline: project.timeline,
        skinFallback: savedSkinFallback(saved, project.timeline, this.skins),
        styles: this.config.state.editContext().styles,
      },
    );
    this.lastChanges = { project, saved, skins: this.skins, prefs, changes };
    return changes;
  }

  /** The layout preset the project was made with, and what changed since; null when none. */
  private applied(): { stored: StoredLayoutPreset; changes: LayoutPresetChange[] } | null {
    const { project } = this.config.state;
    const stored = this.config.layoutPresets.find(project.layoutPresetId);
    if (stored === null) return null;
    return { stored, changes: this.changesOf(stored.layoutPreset.parts) };
  }

  /**
   * Whether the layout preset the project was made with is not in the library (deleted, or not
   * readable), once the library was read: until then it is not known.
   */
  private layoutPresetGone(): boolean {
    const { layoutPresetId } = this.config.state.project;
    const { layoutPresets } = this.config;
    return (
      layoutPresetIdOf(layoutPresetId) !== null &&
      layoutPresets.loaded &&
      layoutPresets.find(layoutPresetId) === null
    );
  }

  /** The name of the built-in or saved layout preset the look started from, and whether it changed since. */
  status(): { name: string | null; modified: boolean } {
    const { layoutPresetId } = this.config.state.project;
    if (this.layoutPresetGone()) return { name: 'Layout preset not available', modified: false };
    const applied = this.applied();
    if (applied !== null) {
      return {
        name: applied.stored.layoutPreset.manifest.name,
        modified: applied.changes.length > 0,
      };
    }
    const builtin = BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === layoutPresetId);
    return {
      name: builtin?.name ?? null,
      modified: builtin !== undefined && this.changesOf(builtin.parts).length > 0,
    };
  }

  render(): HTMLElement[] {
    const { state, layoutPresets } = this.config;
    const { layoutPresetId } = state.project;
    const applied = this.applied();
    const { modified } = this.status();
    const startId = selectedLayoutPreset()?.id ?? null;
    const row = (
      id: string,
      name: string,
      description: string,
      thumb: HTMLElement,
      apply: () => void,
      menu?: HTMLButtonElement,
      tip?: string,
    ): HTMLElement => {
      const current = id === layoutPresetId;
      const button = el(
        'button',
        {
          class: 'studio-layout-preset',
          attrs: {
            type: 'button',
            'aria-pressed': String(current),
            'data-layout-preset': id,
            ...(tip === undefined ? {} : { 'data-tip': tip }),
          },
        },
        [
          thumb,
          el('span', { class: 'studio-layout-preset__text' }, [
            el('span', { class: 'studio-layout-preset__name' }, [
              name,
              current && modified
                ? el('span', { class: 'studio-modified-badge', text: 'Modified' })
                : null,
              id === startId ? startMark() : null,
            ]),
            description === ''
              ? null
              : el('span', { class: 'studio-layout-preset__desc', text: description }),
          ]),
        ],
      );
      button.addEventListener('click', apply);
      if (menu === undefined) return button;
      return el('div', { class: 'studio-layout-preset-row' }, [button, menu]);
    };
    const builtins = BUILTIN_LAYOUT_PRESETS.map((preset) =>
      row(
        preset.id,
        preset.name,
        '',
        layoutThumb(preset.parts.tracks),
        () => this.applyBuiltin(preset.id, preset.name),
        undefined,
        preset.description,
      ),
    );
    const mine = layoutPresets.layoutPresets.map((stored) => {
      const { manifest } = stored.layoutPreset;
      const by = manifest.author === '' ? '' : ` · by ${manifest.author}`;
      return row(
        layoutPresetKey(stored.id),
        manifest.name,
        // Non-breaking hyphens keep the date on one line.
        `Saved ${formatReplayDate(stored.modifiedAt).replaceAll('-', '\u2011')}${by}`,
        layoutThumb(stored.layoutPreset.parts.tracks),
        () => void this.applyLayoutPreset(stored),
        this.menu(stored),
      );
    });
    const save = el('button', {
      class: 'btn btn--ghost btn--sm studio-add',
      text: 'Save current as layout preset…',
      attrs: { type: 'button', 'data-studio': 'save-layout-preset' },
    });
    save.prepend(icon('download', 'sm'));
    save.addEventListener('click', () => void this.saveAsNew());
    const importButton = el('button', {
      class: 'btn btn--ghost btn--sm studio-add',
      text: 'Import layout preset…',
      attrs: { type: 'button', 'data-studio': 'import-layout-preset' },
    });
    importButton.prepend(icon('upload', 'sm'));
    importButton.addEventListener('click', () => void this.pickFile());
    const empty =
      layoutPresets.problem !== null
        ? el('p', {
            class: 'studio-empty',
            text: `Your layout presets cannot be read: ${layoutPresets.problem}`,
          })
        : mine.length === 0
          ? el('p', {
              class: 'studio-empty',
              text: 'Save the look as a layout preset, or import an .ordlayout file (drop it on this panel).',
            })
          : null;
    const { bins } = this.config;
    const builtin = BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === layoutPresetId);
    const builtinChanges = builtin === undefined ? [] : this.changesOf(builtin.parts);
    const modifiedFrom =
      applied !== null && applied.changes.length > 0
        ? {
            look: { name: applied.stored.layoutPreset.manifest.name, changes: applied.changes },
            actions: {
              saveTo: () => void this.saveTo(applied.stored),
              saveAsNew: () => void this.saveAsNew(),
              revert: () => void this.revertLayoutPreset(applied.stored),
            },
          }
        : applied === null && builtin !== undefined && builtinChanges.length > 0
          ? {
              look: { name: builtin.name, changes: builtinChanges },
              actions: {
                saveTo: () => void this.saveAsNew(),
                saveAsNew: () => void this.saveAsNew(),
                revert: () => this.revertBuiltin(builtin.id, builtin.name),
              },
            }
          : null;
    return [
      ...(this.layoutPresetGone()
        ? [unavailableBox({ saveAsNew: () => void this.saveAsNew() })]
        : []),
      ...(modifiedFrom === null ? [] : [modifiedBox(modifiedFrom.look, modifiedFrom.actions)]),
      ...bin(bins, { id: 'layouts-builtin', title: 'Built-in', count: builtins.length }, builtins),
      ...bin(bins, { id: 'layouts-mine', title: 'Mine', count: mine.length }, [
        ...mine,
        ...(empty === null ? [] : [empty]),
        save,
        importButton,
      ]),
    ];
  }

  private menu(stored: StoredLayoutPreset): HTMLButtonElement {
    const button = el(
      'button',
      {
        class: 'icon-btn icon-btn--sm studio-layout-preset-menu',
        attrs: {
          type: 'button',
          'aria-label': 'Layout preset actions',
          'data-layout-preset-menu': stored.id,
        },
      },
      [icon('ellipsis')],
    );
    attachDropdown(
      button,
      [
        {
          label: 'Apply…',
          icon: 'sliders-horizontal',
          name: 'apply',
          run: () => this.applyDialog(stored),
        },
        { label: 'Rename…', icon: 'pencil', name: 'rename', run: () => void this.rename(stored) },
        {
          label: 'Duplicate',
          icon: 'copy',
          name: 'duplicate',
          run: () => void this.duplicate(stored),
        },
        { label: 'Export…', icon: 'download', name: 'export', run: () => this.exportFile(stored) },
        {
          label: 'Delete',
          icon: 'trash-2',
          name: 'delete',
          danger: true,
          run: () => void this.remove(stored),
        },
      ],
      `layoutPreset:${stored.id}`,
    );
    return button;
  }

  /**
   * Makes the layout preset applied as a whole the one new projects start from, when the switch
   * for it is on (Settings › Playback). A layout preset without tracks (a thumbnail's style alone)
   * is no look to start a project from.
   */
  private remember(id: string, name: string, parts: LayoutPresetParts): void {
    if (parts.tracks !== undefined) rememberAppliedLayoutPreset({ id, name });
  }

  private fail(error: unknown): void {
    console.error(error);
    this.config.toast(describeError(error), 'error');
  }

  /** Revert of a project made with the built-in layout preset `id`: its look again, and no layout preset chosen. */
  private revertBuiltin(id: string, name: string): void {
    this.applyBuiltin(id, name, false);
  }

  /** Revert of a project made with `stored`: its look again, and no layout preset chosen. */
  private revertLayoutPreset(stored: StoredLayoutPreset): Promise<void> {
    return this.applyLayoutPreset(stored, false);
  }

  /** Applies the built-in layout preset `id`; `chosen` is false for Revert, which picks no layout preset. */
  private applyBuiltin(id: string, name: string, chosen = true): void {
    const preset = BUILTIN_LAYOUT_PRESETS.find((entry) => entry.id === id);
    if (preset === undefined) return;
    // The tracks, the scenes and the theme, as a saved layout preset's parts are applied (the
    // background clips under the cards start as the preset's card templates say).
    const applied = this.applyParts(preset.parts, id, `Apply ${name}`);
    if (applied === null) return;
    if (chosen) rememberAppliedLayoutPreset({ id, name });
    // Clips in styles this version does not draw yet are said so, not hidden.
    const fallbacks = layoutPresetFallbacks(id);
    this.appliedToast(
      fallbacks === 0
        ? `Applied ${name}`
        : `Applied ${name} · ${fallbacks} element${fallbacks === 1 ? '' : 's'} in a style that comes later, shown in the default style for now`,
      applied,
    );
  }

  /**
   * Applies the parts of `parts`: those of the project (its Auto cursor and skin included) as one
   * step of its history, the video export settings to the settings. Returns null, having changed
   * nothing and told why, when the tracks cannot be applied; else what the user is told besides:
   * the skin the library lacks, if any, what could not be applied as the layout preset has it
   * (clips that could not be placed), and what applying the tracks did (`said`: keyframes kept, tracks added and removed).
   */
  private applyParts(
    parts: LayoutPresetParts,
    layoutPresetId: string | null,
    label: string,
  ): { missingSkin: string | null; notes: string[]; said: string[] } | null {
    const { state } = this.config;
    const prefs = this.config.prefs();
    const notes: string[] = [];
    const said: string[] = [];
    let project: Partial<StudioProject>;
    try {
      project = projectFromParts(
        parts,
        state.project,
        prefs,
        state.editContext(),
        (message) => notes.push(message),
        (message) => said.push(message),
        this.skins,
      );
    } catch (error) {
      if (!(error instanceof LayoutPresetApplyError)) throw error;
      this.config.toast(error.message, 'error');
      return null;
    }
    // The skin goes into every playfield and game sound clip, in the same step as the rest of the
    // look (each clip keeps its own copy afterwards).
    const skin = skinFromParts(parts, this.skins);
    const change: Partial<StudioProject> = { ...project };
    if (skin !== null) {
      Object.assign(
        change,
        withSkinGiven(
          {
            timeline: project.timeline ?? state.project.timeline,
            skipIntro: state.project.skipIntro,
          },
          skin.skin,
        ),
      );
    }
    state.commit(layoutPresetId === null ? change : { ...change, layoutPresetId }, label);
    const next = prefsFromParts(parts, prefs);
    if (next !== prefs) this.config.applyPrefs(next);
    return { missingSkin: skin?.missingSkin ?? null, notes, said };
  }

  /** Tells what was applied, with what came of it besides (a warning when something went wrong). */
  private appliedToast(
    text: string,
    { missingSkin, notes, said }: { missingSkin: string | null; notes: string[]; said: string[] },
  ): void {
    const problems = [
      ...(missingSkin === null ? [] : [`the skin “${missingSkin}” is not in the library`]),
      ...notes,
    ];
    this.config.toast(
      [text, ...said, ...problems].join(' · '),
      problems.length === 0 ? 'success' : 'warning',
    );
  }

  /** The dialog that applies some of the parts of `stored` to the project. */
  private applyDialog(stored: StoredLayoutPreset): void {
    openApplyDialog(stored, (parts) => {
      const chosen = layoutPresetWithParts(stored.layoutPreset, parts).parts;
      void this.readSkins().then(() => {
        // Every part: the project is then made with it; some: it keeps the one it had.
        // The theme of a version 1 file is no part to choose: the parts the user can tick are these.
        const whole =
          parts.length ===
          LAYOUT_PRESET_PARTS.filter((part) => Object.hasOwn(stored.layoutPreset.parts, part))
            .length;
        const applied = this.applyParts(
          chosen,
          whole ? layoutPresetKey(stored.id) : null,
          whole
            ? `Apply ${stored.layoutPreset.manifest.name}`
            : `Apply parts of ${stored.layoutPreset.manifest.name}`,
        );
        if (applied === null) return;
        if (whole) {
          this.remember(
            layoutPresetKey(stored.id),
            stored.layoutPreset.manifest.name,
            stored.layoutPreset.parts,
          );
        }
        this.appliedToast(
          `Applied ${parts.length} part${parts.length === 1 ? '' : 's'} of ${stored.layoutPreset.manifest.name}`,
          applied,
        );
      });
    });
  }

  /** Applies `stored`; `chosen` is false for Revert, which picks no layout preset. */
  private async applyLayoutPreset(stored: StoredLayoutPreset, chosen = true): Promise<void> {
    if (this.skins.length === 0) await this.readSkins();
    const name = stored.layoutPreset.manifest.name;
    const applied = this.applyParts(
      stored.layoutPreset.parts,
      layoutPresetKey(stored.id),
      `Apply ${name}`,
    );
    if (applied === null) return;
    if (chosen) this.remember(layoutPresetKey(stored.id), name, stored.layoutPreset.parts);
    this.appliedToast(`Applied ${name}`, applied);
  }

  /** The preset the look started from, for a new layout preset's manifest. */
  private baseLayoutPreset(): string | null {
    const { layoutPresetId } = this.config.state.project;
    if (layoutPresetId?.startsWith('builtin:') === true) return layoutPresetId;
    return (
      this.config.layoutPresets.find(layoutPresetId)?.layoutPreset.manifest.baseLayoutPreset ?? null
    );
  }

  /** Makes the project follow what was saved, as one step called `label` (see `followingSaved`). */
  private followSaved(
    parts: LayoutPresetParts,
    label: string,
    layoutPresetId: string | null,
  ): void {
    const { state } = this.config;
    const change = followingSaved(state.project, parts, layoutPresetId, this.skins);
    if (change !== null) state.commit(change, label);
  }

  private async saveAsNew(): Promise<void> {
    try {
      const { layoutPresets } = this.config;
      // The names of the skins come from the list: saved before it is read, the clips would lose them.
      await this.skinsRead;
      const chosen = await chooseLookToSave({
        now: this.nowParts(),
        appVersion: this.appVersion,
        replaces: (name) => layoutPresets.findByName(name) !== null,
      });
      if (chosen === null) return;
      const name = chosen.name;
      // A name the user's layout preset has: that one is replaced (it keeps its id, author and description).
      const replaced = layoutPresets.findByName(name);
      const made = newLayoutPreset(
        name,
        chosen.parts,
        this.appVersion,
        this.baseLayoutPreset(),
        chosen.files,
      );
      const layoutPreset: LayoutPreset =
        replaced === null
          ? made
          : {
              ...made,
              manifest: {
                ...made.manifest,
                author: replaced.layoutPreset.manifest.author,
                description: replaced.layoutPreset.manifest.description,
              },
            };
      const stored = await call('layoutPresets.save', {
        id: replaced?.id ?? null,
        layoutPreset,
      });
      await layoutPresets.refresh();
      this.followSaved(
        layoutPreset.parts,
        `${replaced === null ? 'Save' : 'Replace'} layout preset ${name}`,
        layoutPresetKey(stored.id),
      );
      this.config.toast(
        `${replaced === null ? 'Saved' : 'Replaced'} layout preset ${name}`,
        'success',
      );
    } catch (error) {
      this.fail(error);
    }
  }

  /**
   * The files `parts` use (the layout's and the thumbnail's), as a layout preset packs them; fails when
   * one is not in the library any more.
   */
  private async packedFiles(parts: LayoutPresetParts): Promise<LayoutPresetAsset[]> {
    const files = layoutPresetAssets(parts, await refreshAssets());
    if (files === null) {
      throw new Error(
        'A file of the look (a picture, video or sound) is not in the library any more; choose it again, or remove it.',
      );
    }
    return files;
  }

  /**
   * Saves the look in place of the parts `stored` has, in one click (the whole time line, as it
   * is now). A built-in layout preset cannot be written to: saving then asks for a name.
   */
  private async saveTo(stored: StoredLayoutPreset): Promise<void> {
    try {
      await this.skinsRead;
      const now = this.nowParts();
      const layoutPreset = layoutPresetSavedTo(
        stored.layoutPreset,
        now,
        await this.packedFiles(now),
      );
      await call('layoutPresets.save', { id: stored.id, layoutPreset });
      await this.config.layoutPresets.refresh();
      this.followSaved(layoutPreset.parts, `Save to ${stored.layoutPreset.manifest.name}`, null);
      this.config.toast(`Saved to ${stored.layoutPreset.manifest.name}`, 'success');
    } catch (error) {
      this.fail(error);
    }
  }

  private async rename(stored: StoredLayoutPreset): Promise<void> {
    const name = await askLayoutPresetName({
      title: 'Rename layout preset',
      value: stored.layoutPreset.manifest.name,
      action: 'Rename',
    });
    if (name === null || name === stored.layoutPreset.manifest.name) return;
    await call('layoutPresets.rename', { id: stored.id, name }).then(
      () => this.config.layoutPresets.refresh(),
      (error: unknown) => this.fail(error),
    );
  }

  private async duplicate(stored: StoredLayoutPreset): Promise<void> {
    await call('layoutPresets.duplicate', { id: stored.id }).then(
      () => this.config.layoutPresets.refresh(),
      (error: unknown) => this.fail(error),
    );
  }

  private exportFile(stored: StoredLayoutPreset): void {
    openExportDialog(
      stored,
      (parts, author) => call('layoutPresets.exportFile', { id: stored.id, parts, author }),
      (fileName) => this.config.toast(`Saved ${fileName}`, 'success'),
      (error) => this.fail(error),
    );
  }

  private remove(stored: StoredLayoutPreset): Promise<void> {
    return deleteLayoutPreset(stored, this.config.layoutPresets, this.config.toast, (error) =>
      this.fail(error),
    );
  }

  private async pickFile(): Promise<void> {
    try {
      const token = await call('layoutPresets.pickFile', {});
      if (token !== null) await this.importFile(token);
    } catch (error) {
      this.fail(error);
    }
  }

  /** Whether `name` is a layout preset's file, by its extension. */
  static isLayoutPresetFile(name: string): boolean {
    return name.toLowerCase().endsWith(LAYOUT_PRESET_FILE_EXTENSION);
  }

  /** Imports the dropped `.ordlayout` file `file` (see {@link importFile}). */
  async importDropped(file: File): Promise<void> {
    try {
      await this.importFile(await dropLayoutPresetFile(file));
    } catch (error) {
      this.fail(error);
    }
  }

  /**
   * Shows what the `.ordlayout` file `token` names holds (a token of `layoutPresets.pickFile` or
   * `layoutPresets.dropFile`), and imports what the user chooses.
   */
  private async importFile(token: string): Promise<void> {
    let preview: LayoutPresetImportPreview;
    try {
      preview = await call('layoutPresets.previewImport', { token });
    } catch (error) {
      this.fail(error);
      return;
    }
    if (this.skins.length === 0) await this.readSkins();
    openImportDialog(preview, (choice) => this.runImport(token, preview.sha256, choice));
  }

  private async runImport(token: string, sha256: string, choice: ImportChoice): Promise<void> {
    try {
      const { layoutPreset, stored } = await call('layoutPresets.import', {
        token,
        sha256,
        parts: choice.parts,
        name: choice.name,
        stylePacks: choice.stylePacks,
      });
      // The import may have installed packs: the page reads them now, not when the main process's
      // event arrives, so that applying the layout does not resolve against a registry without them.
      await refreshStylePacks().catch((error: unknown) => console.error(error));
      await this.config.layoutPresets.refresh();
      if (stored === null) {
        const applied = this.applyParts(
          layoutPreset.parts,
          null,
          `Apply parts of ${layoutPreset.manifest.name}`,
        );
        if (applied === null) return;
        this.appliedToast(
          `Applied ${choice.parts.length} part${choice.parts.length === 1 ? '' : 's'} of ${layoutPreset.manifest.name}`,
          applied,
        );
        return;
      }
      if (choice.apply) await this.applyLayoutPreset(stored);
      else this.config.toast(`Imported ${stored.layoutPreset.manifest.name}`, 'success');
    } catch (error) {
      this.fail(error);
      throw error;
    }
  }
}
