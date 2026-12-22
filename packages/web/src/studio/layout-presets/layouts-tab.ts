/**
 * The Layouts tab of the studio's library: whole looks in one click. The built-in layout presets
 * come first, then the user's (each with a thumbnail of its tracks, its name, when it was saved
 * and by whom, and a menu to rename, duplicate, export or delete it), then the style folders the
 * project follows (see `look-folders.ts`). The look can be saved as a new layout preset, and
 * `.ordlayout` files imported (picked, or dropped on the library), with a preview first.
 *
 * A project made with a layout preset shows "Modified" once its look differs from it, and a box
 * (see `layouts-modified.ts`) lists what changed, to save it to the layout preset, save it as a
 * new one, or go back. A layout preset is only a starting point: deleting it changes nothing in
 * the project; the tab then says it is gone and saving offers a new one.
 */

import {
  BUILTIN_LAYOUT_PRESETS,
  builtinLayoutPresetById,
  LAYOUT_PRESET_FILE_EXTENSION,
  LAYOUT_PRESET_PARTS,
  layoutPresetOfShape,
  layoutPresetWithParts,
  shapeOfLayoutPreset,
} from '@ord/core';
import { shapeOf } from '@ord/core/edit';
import type {
  LayoutPreset,
  LayoutPresetAsset,
  LayoutPresetImportPreview,
  LayoutPresetParts,
  SkinInfo,
  StoredLayoutPreset,
} from '@ord/core';
import { el } from '../../dom.ts';
import { bin } from '../library/bin.ts';
import type { BinState } from '../library/bin.ts';
import { call, dropLayoutPresetFile } from '../../ipc.ts';
import { refreshStylePacks } from '../../project/pack-list.ts';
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
import { PresetFitter } from '../../layout-presets/fit-preset.ts';
import { SkinBoxes } from '../../layout-presets/skin-boxes.ts';
import type { LoadSkinPictures } from '../../layout-presets/skin-boxes.ts';
import { layoutPresetKey } from '../../layout-presets/layout-preset-library.ts';
import type { LayoutPresetLibrary } from '../../layout-presets/layout-preset-library.ts';
import {
  newLayoutPreset,
  layoutPresetSavedTo,
  followingSaved,
  orderedParts,
} from '../../layout-presets/layout-preset-look.ts';
import { shortenedCardsText } from '../../layout-presets-ui/part-summaries.ts';
import { chooseLookToSave } from '../../layout-presets-ui/save-look.ts';
import { attachDropdown } from '../../ui/dropdown.ts';
import { icon } from '../../ui/icons.ts';
import type { ToastKind } from '../../messages.ts';
import { layoutPresetAssets, refreshAssets } from '../../assets/asset-catalogue.ts';
import { deleteLayoutPreset } from './layout-delete.ts';
import { onStartLayoutPresetChanged, selectedLayoutPreset } from '../../prefs/prefs-store.ts';
import { layoutPresetFallbacks } from '../../project/project.ts';
import { LaterEdit } from '../../project/later-edit.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { startMark } from './start-mark.ts';
import { absentSkin, withAwaySkins } from '../../skin/absent-skins.ts';
import { modifiedBox, unavailableBox } from './layouts-modified.ts';
import { LayoutsApply } from './layouts-apply.ts';
import { LayoutsLook } from './layouts-look.ts';
import { LookFolders } from './look-folders.ts';
import { layoutThumb } from './thumbs.ts';

/**
 * The parts `chosen` of `offered`, as they are over the layout preset that is replaced (`over`). A
 * part that could not be offered, as its skin has no name that is known, stays the replaced one's.
 */
function partsSavedOver(
  chosen: LayoutPresetParts,
  offered: LayoutPresetParts,
  over: LayoutPresetParts,
): LayoutPresetParts {
  return orderedParts(
    Object.fromEntries(
      Object.entries(over).filter(
        ([part]) => Object.hasOwn(chosen, part) || !Object.hasOwn(offered, part),
      ),
    ),
  );
}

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
  /** Loads a skin's pictures as the project's play draws them. */
  readonly skinPictures: LoadSkinPictures;
  /** The tab's content is stale (the layout presets or the skins were read again). */
  changed(): void;
  /** What `status` says of the project may be another now, though the project is the same. */
  statusChanged(): void;
}

export class LayoutsTab {
  private readonly config: LayoutsTabConfig;
  private readonly stopLayoutPresets: () => void;
  private readonly stopStart: () => void;
  private readonly folders: LookFolders;
  private skins: readonly SkinInfo[] = [];
  private appVersion = '0.0.0';
  private readonly look: LayoutsLook;
  private readonly applying: LayoutsApply;

  constructor(config: LayoutsTabConfig) {
    this.config = config;
    const fitter = new PresetFitter(
      new SkinBoxes(config.skinPictures),
      () => config.state.editContext().styles,
    );
    const skins = (): readonly SkinInfo[] => this.skins;
    this.look = new LayoutsLook({
      state: config.state,
      layoutPresets: config.layoutPresets,
      prefs: () => config.prefs(),
      skins,
      fitter,
      changed: () => {
        config.changed();
        config.statusChanged();
      },
    });
    this.applying = new LayoutsApply({
      state: config.state,
      prefs: () => config.prefs(),
      applyPrefs: (next) => config.applyPrefs(next),
      toast: config.toast,
      skins,
      fitter,
    });
    this.stopLayoutPresets = config.layoutPresets.subscribe(() => config.changed());
    // The row that new projects start from carries a mark: drawn again when it changes.
    this.stopStart = onStartLayoutPresetChanged(() => config.changed());
    this.skinsRead = this.readSkins();
    this.folders = new LookFolders({
      ...config,
      parts: () => this.skinsRead.then(() => this.look.nowParts()),
      appVersion: () => this.appVersion,
    });
    call('app.info', {}).then(
      (info) => (this.appVersion = info.version),
      () => {},
    );
  }

  /** Stops following the libraries. */
  dispose(): void {
    this.stopLayoutPresets();
    this.stopStart();
    this.folders.dispose();
  }

  /** The first reading of the library's skins: what a layout preset is saved after, to name the skins of the clips' mod icons. */
  private readonly skinsRead: Promise<void>;

  private async readSkins(): Promise<void> {
    try {
      this.skins = withAwaySkins(await call('library.listSkins', {}));
      this.config.changed();
    } catch {
      // Without the list, a new layout preset is saved without a skin until it can be read.
    }
  }

  /** The layout preset's parts the project is now in (see `LayoutsLook.nowParts`). */
  nowParts(): ReturnType<LayoutsLook['nowParts']> {
    return this.look.nowParts();
  }

  /** The stored layout preset the project was last put in and what differs from it, or null. */
  applied(): ReturnType<LayoutsLook['applied']> {
    return this.look.applied();
  }

  /** The name of the built-in or saved layout preset the look started from, and whether it changed since. */
  status(): { name: string | null; modified: boolean } {
    return this.look.status();
  }

  render(): HTMLElement[] {
    const { state, layoutPresets } = this.config;
    const { layoutPresetId } = state.project;
    const applied = this.look.applied();
    const { modified } = this.look.status();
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
    const builtin = builtinLayoutPresetById(layoutPresetId);
    const builtinChanges = builtin === undefined ? [] : this.look.changesOf(builtin);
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
      ...(this.look.layoutPresetGone()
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
      ...this.folders.render(),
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
    const preset = builtinLayoutPresetById(id);
    if (preset === undefined) return;
    const put = (): void => {
      // The tracks, the scenes and the theme, as a saved layout preset's parts are applied (the
      // background clips under the cards start as the preset's card templates say).
      const applied = this.applying.put(preset, id, `Apply ${name}`);
      if (applied === null) return;
      if (chosen) this.applying.remember(id, name, preset);
      // Clips in styles this version does not draw yet are said so, not hidden.
      const fallbacks = layoutPresetFallbacks(id);
      const later = ` · ${fallbacks} element${fallbacks === 1 ? '' : 's'} in a style that comes later, shown in the default style for now`;
      this.applying.tellWhole(name, applied, fallbacks === 0 ? '' : later);
    };
    if (this.applying.isReady(preset)) {
      put();
      return;
    }
    const work = new LaterEdit(this.config.state);
    void this.applying.whenReady(preset, work, name).then((ready) => {
      if (ready) put();
    });
  }

  /** The dialog that applies some of the parts of `stored` to the project. */
  private applyDialog(stored: StoredLayoutPreset): void {
    openApplyDialog(stored, (parts) => {
      const { layoutPreset } = stored;
      const { name } = layoutPreset.manifest;
      const chosen = layoutPresetWithParts(layoutPreset, parts);
      const work = new LaterEdit(this.config.state);
      void this.readSkins().then(async () => {
        if (!(await this.applying.whenReady(chosen, work, name))) return;
        // Every part: the project is then made with it; some: it keeps the one it had.
        // The theme of a version 1 file is no part to choose: the parts the user can tick are these.
        const whole =
          parts.length ===
          LAYOUT_PRESET_PARTS.filter((part) => Object.hasOwn(layoutPreset.parts, part)).length;
        const id = layoutPresetKey(stored.id);
        const applied = this.applying.put(
          chosen,
          whole ? id : null,
          whole ? `Apply ${name}` : `Apply parts of ${name}`,
        );
        if (applied === null) return;
        if (whole) this.applying.remember(id, name, layoutPreset);
        this.applying.tellParts(name, parts.length, applied);
      });
    });
  }

  private async applyLayoutPreset(
    stored: StoredLayoutPreset,
    chosen = true,
    imported: LaterEdit | null = null,
  ): Promise<void> {
    const work = imported ?? new LaterEdit(this.config.state);
    if (this.skins.length === 0) await this.readSkins();
    const { layoutPreset } = stored;
    const { name } = layoutPreset.manifest;
    const done = imported === null ? undefined : 'imported';
    if (!(await this.applying.whenReady(layoutPreset, work, name, done))) return;
    const id = layoutPresetKey(stored.id);
    const applied = this.applying.put(layoutPreset, id, `Apply ${name}`);
    if (applied === null) return;
    if (chosen) this.applying.remember(id, name, layoutPreset);
    this.applying.tellWhole(name, applied);
  }

  /** The preset the look started from, for a new layout preset's manifest. */
  private baseLayoutPreset(): string | null {
    const { layoutPresetId } = this.config.state.project;
    if (layoutPresetId?.startsWith('builtin:') === true) return layoutPresetId;
    return (
      this.config.layoutPresets.find(layoutPresetId)?.layoutPreset.manifest.baseLayoutPreset ?? null
    );
  }

  private maySave({ status }: LaterEdit): boolean {
    if (status === 'other') {
      this.config.toast('Nothing was saved: another version was opened.', 'warning');
    }
    return status === 'here';
  }

  private async followSaved(
    work: LaterEdit,
    parts: LayoutPresetParts,
    label: string,
    layoutPresetId: string | null,
  ): Promise<void> {
    if ((await work.ready()) !== 'here') return;
    const { state } = work;
    const change = followingSaved(
      state.project,
      parts,
      layoutPresetId,
      this.skins,
      (id) => absentSkin(id)?.state === 'away',
    );
    if (change !== null) state.commit(change, label);
  }

  private async saveAsNew(): Promise<void> {
    try {
      const { layoutPresets } = this.config;
      const work = new LaterEdit(this.config.state);
      // The names of the skins come from the list: saved before it is read, the clips would lose them.
      await this.skinsRead;
      if (!this.maySave(work)) return;
      const now = this.look.nowParts();
      const chosen = await chooseLookToSave({
        now,
        shortened: this.look.shortenedCards(),
        appVersion: this.appVersion,
        replaces: (name) => layoutPresets.findByName(name) !== null,
      });
      if (chosen === null) return;
      const name = chosen.name;
      // A name the user's layout preset has: that one is replaced (it keeps its id, author and description).
      const replaced = layoutPresets.findByName(name);
      const parts =
        replaced === null
          ? chosen.parts
          : partsSavedOver(chosen.parts, now, this.look.nowParts(replaced.layoutPreset.parts));
      const made = layoutPresetOfShape(
        newLayoutPreset(name, parts, this.appVersion, this.baseLayoutPreset(), chosen.files),
        shapeOf(this.config.state.project.timeline),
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
      await this.followSaved(
        work,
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
   * is now). A built-in layout preset cannot be written to: saving then asks for a name; so it does
   * for one of the other shape than the project, which keeps its shape.
   */
  private async saveTo(stored: StoredLayoutPreset): Promise<void> {
    if (shapeOfLayoutPreset(stored.layoutPreset) !== shapeOf(this.config.state.project.timeline)) {
      await this.saveAsNew();
      return;
    }
    try {
      const work = new LaterEdit(this.config.state);
      await this.skinsRead;
      if (!this.maySave(work)) return;
      const now = this.look.nowParts(stored.layoutPreset.parts);
      const shortened =
        stored.layoutPreset.parts.timeline === undefined
          ? null
          : shortenedCardsText(this.look.shortenedCards());
      const layoutPreset = layoutPresetSavedTo(
        stored.layoutPreset,
        now,
        await this.packedFiles(now),
      );
      await call('layoutPresets.save', { id: stored.id, layoutPreset });
      await this.config.layoutPresets.refresh();
      const label = `Save to ${stored.layoutPreset.manifest.name}`;
      await this.followSaved(work, layoutPreset.parts, label, null);
      const told = shortened === null ? '' : `. ${shortened}`;
      this.config.toast(`Saved to ${stored.layoutPreset.manifest.name}${told}`, 'success');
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
    const work = new LaterEdit(this.config.state);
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
        const { name } = layoutPreset.manifest;
        if (!(await this.applying.whenReady(layoutPreset, work, name))) return;
        const applied = this.applying.put(layoutPreset, null, `Apply parts of ${name}`);
        if (applied !== null) this.applying.tellParts(name, choice.parts.length, applied);
        return;
      }
      if (choice.apply) await this.applyLayoutPreset(stored, true, work);
      else this.config.toast(`Imported ${stored.layoutPreset.manifest.name}`, 'success');
    } catch (error) {
      this.fail(error);
      throw error;
    }
  }
}
