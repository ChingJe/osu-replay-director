/**
 * The Presets tab of the studio's library: whole looks in one click. The built-in presets come
 * first, then the user's style profiles (kept in the library, each with a thumbnail of its
 * layout, its name, when it was saved and by whom, and a menu to rename, duplicate, export or
 * delete it). The look can be saved as a new profile, and `.ordprofile` files imported (picked,
 * or dropped on the library), with a preview before anything is written.
 *
 * A project made with a profile shows "edited" once its look differs from the profile, and the
 * line "Modified from <profile>" lists what changed, to save it to the profile, save it as a new
 * one, or go back to the profile. A profile is only a starting point: the project keeps its own
 * look, so deleting the profile changes nothing in it; the tab then says the profile is gone and
 * saving offers a new profile.
 */

import {
  BUILTIN_PRESETS,
  PROFILE_FILE_EXTENSION,
  profileChanges,
  profileWithParts,
} from '@ord/core';
import type {
  Profile,
  ProfileAsset,
  ProfileChange,
  ProfileImportPreview,
  ProfileParts,
  SkinInfo,
  StoredProfile,
} from '@ord/core';
import { el } from '../dom.ts';
import { call, dropProfileFile } from '../ipc.ts';
import { describeError } from '../messages.ts';
import { formatReplayDate } from '../library/replay-model.ts';
import type { Prefs } from '../prefs.ts';
import { openImportDialog } from '../profiles-ui/import-dialog.ts';
import type { ImportChoice } from '../profiles-ui/import-dialog.ts';
import {
  askProfileName,
  confirmProfileDelete,
  openApplyDialog,
  openExportDialog,
} from '../profiles-ui/profile-dialogs.ts';
import { profileIdOf, profilePresetId } from '../profiles-ui/profile-library.ts';
import type { ProfileLibrary } from '../profiles-ui/profile-library.ts';
import {
  currentParts,
  newProfile,
  prefsFromParts,
  profileSavedTo,
  projectFromParts,
} from '../profiles-ui/profile-look.ts';
import { chooseLookToSave } from '../profiles-ui/save-look.ts';
import { attachDropdown } from '../ui/dropdown.ts';
import { icon } from '../ui/icons.ts';
import type { ToastKind } from '../ui/toast.ts';
import { profileAssets, refreshAssets } from '../assets/asset-catalogue.ts';
import { removeUnusedAssets } from '../assets/asset-keep.ts';
import { rememberPreset } from '../prefs-store.ts';
import { presetFallbacks, presetLook } from './project.ts';
import type { StudioState } from './studio-state.ts';
import { layoutThumb } from './thumbs.ts';

/** Most changes the "Modified from" line lists; the rest are counted. */
const MAX_LISTED_CHANGES = 6;

export interface PresetsTabConfig {
  readonly state: StudioState;
  readonly profiles: ProfileLibrary;
  /** The player's settings now. */
  prefs(): Prefs;
  /** Applies settings a profile gives (the playback loads again when the skin or look change). */
  applyPrefs(next: Prefs): void;
  toast(message: string, kind?: ToastKind): void;
  /** The tab's content is stale (the profiles or the skins were read again). */
  changed(): void;
}

export class PresetsTab {
  private readonly config: PresetsTabConfig;
  private readonly stopProfiles: () => void;
  private skins: readonly SkinInfo[] = [];
  private appVersion = '0.0.0';
  /** The changes last worked out, and what from. */
  private lastChanges: {
    project: object;
    stored: StoredProfile;
    skins: readonly SkinInfo[];
    prefs: string;
    changes: ProfileChange[];
  } | null = null;

  constructor(config: PresetsTabConfig) {
    this.config = config;
    this.stopProfiles = config.profiles.subscribe(() => config.changed());
    void this.readSkins();
    call('app.info', {}).then(
      (info) => (this.appVersion = info.version),
      () => {},
    );
  }

  /** Stops following the profile library. */
  dispose(): void {
    this.stopProfiles();
  }

  private async readSkins(): Promise<void> {
    try {
      this.skins = await call('library.listSkins', {});
      this.config.changed();
    } catch {
      // Without the list, a new profile is saved without a skin until it can be read (saving to
      // a profile keeps the skin it has).
    }
  }

  /** The parts of the look as it is now; `base` gives what the application keeps no setting of. */
  private nowParts(base?: ProfileParts): ProfileParts {
    const prefs = this.config.prefs();
    const skin = this.skins.find((entry) => entry.id === prefs.skinId);
    return currentParts(
      { project: this.config.state.project, prefs, skinName: skin?.name ?? null },
      base,
    );
  }

  /** The profile the project was made with, and what changed since; null when none. */
  private applied(): { stored: StoredProfile; changes: ProfileChange[] } | null {
    const { project } = this.config.state;
    const stored = this.config.profiles.find(project.presetId);
    if (stored === null) return null;
    // Asked for on every redraw (a drag redraws each frame): worked out again only when the
    // project, the profile, the skins or the settings changed.
    const prefs = JSON.stringify(this.config.prefs());
    const last = this.lastChanges;
    if (
      last !== null &&
      last.project === project &&
      last.stored === stored &&
      last.skins === this.skins &&
      last.prefs === prefs
    ) {
      return { stored, changes: last.changes };
    }
    const saved = stored.profile.parts;
    const changes = profileChanges(saved, this.nowParts(saved));
    this.lastChanges = { project, stored, skins: this.skins, prefs, changes };
    return { stored, changes };
  }

  /**
   * Whether the profile the project was made with is not in the library (deleted, or not
   * readable), once the library was read: until then it is not known.
   */
  private profileGone(): boolean {
    const { presetId } = this.config.state.project;
    const { profiles } = this.config;
    return profileIdOf(presetId) !== null && profiles.loaded && profiles.find(presetId) === null;
  }

  /** The name of the preset or profile the look started from, and whether it changed since. */
  status(): { name: string | null; edited: boolean } {
    const { presetId, edited } = this.config.state.project;
    if (this.profileGone()) return { name: 'Profile not available', edited: false };
    const applied = this.applied();
    if (applied !== null) {
      return { name: applied.stored.profile.manifest.name, edited: applied.changes.length > 0 };
    }
    const builtin = BUILTIN_PRESETS.find((entry) => entry.id === presetId);
    return { name: builtin?.name ?? null, edited };
  }

  render(): HTMLElement[] {
    const { state, profiles } = this.config;
    const { presetId } = state.project;
    const applied = this.applied();
    const { edited } = this.status();
    const row = (
      id: string,
      name: string,
      description: string,
      thumb: HTMLElement,
      apply: () => void,
      menu?: HTMLButtonElement,
    ): HTMLElement => {
      const current = id === presetId;
      const button = el(
        'button',
        {
          class: 'studio-preset',
          attrs: { type: 'button', 'aria-pressed': String(current), 'data-preset': id },
        },
        [
          thumb,
          el('span', { class: 'studio-preset__text' }, [
            el('span', { class: 'studio-preset__name' }, [
              name,
              current && edited ? el('span', { class: 'studio-edited', text: 'edited' }) : null,
            ]),
            el('span', { class: 'studio-preset__desc', text: description }),
          ]),
        ],
      );
      button.addEventListener('click', apply);
      if (menu === undefined) return button;
      return el('div', { class: 'studio-preset-row' }, [button, menu]);
    };
    const builtins = BUILTIN_PRESETS.map((preset) =>
      row(
        preset.id,
        preset.name,
        preset.description,
        layoutThumb(presetLook(preset.id)!.layout),
        () => this.applyBuiltin(preset.id, preset.name),
      ),
    );
    const mine = profiles.profiles.map((stored) => {
      const { manifest } = stored.profile;
      const by = manifest.author === '' ? '' : ` · by ${manifest.author}`;
      return row(
        profilePresetId(stored.id),
        manifest.name,
        // Non-breaking hyphens keep the date on one line.
        `Saved ${formatReplayDate(stored.modifiedAt).replaceAll('-', '\u2011')}${by}`,
        layoutThumb(stored.profile.parts.layout ?? { elements: [] }),
        () => void this.applyProfile(stored),
        this.menu(stored),
      );
    });
    const save = el('button', {
      class: 'btn btn--ghost btn--sm studio-add',
      text: 'Save current as profile…',
      attrs: { type: 'button', 'data-studio': 'save-profile' },
    });
    save.prepend(icon('download', 'sm'));
    save.addEventListener('click', () => void this.saveAsNew());
    const importButton = el('button', {
      class: 'btn btn--ghost btn--sm studio-add',
      text: 'Import style profile…',
      attrs: { type: 'button', 'data-studio': 'import-profile' },
    });
    importButton.prepend(icon('upload', 'sm'));
    importButton.addEventListener('click', () => void this.pickFile());
    const empty =
      profiles.problem !== null
        ? el('p', {
            class: 'studio-empty',
            text: `Your style profiles cannot be read: ${profiles.problem}`,
          })
        : mine.length === 0
          ? el('p', {
              class: 'studio-empty',
              text: 'Save the look as a style profile, or import an .ordprofile file (drop it here).',
            })
          : null;
    return [
      ...(this.profileGone() ? [this.unavailableBox()] : []),
      ...(applied !== null && applied.changes.length > 0 ? [this.changesBox(applied)] : []),
      el('div', { class: 'studio-sec', text: 'Built-in' }),
      ...builtins,
      el('div', { class: 'studio-sec', text: 'Mine' }),
      ...mine,
      ...(empty === null ? [] : [empty]),
      save,
      importButton,
    ];
  }

  private action(label: string, name: string, run: () => void, primary = false): HTMLElement {
    const button = el('button', {
      class: primary ? 'btn btn--primary btn--sm' : 'btn btn--ghost btn--sm',
      text: label,
      attrs: { type: 'button', 'data-studio': name },
    });
    button.addEventListener('click', run);
    return button;
  }

  /** The profile the project was made with is not available: the look stays, saving makes a new profile. */
  private unavailableBox(): HTMLElement {
    return el(
      'div',
      { class: 'studio-modified', attrs: { 'data-studio': 'profile-unavailable' } },
      [
        el('div', { class: 'studio-modified__head' }, [
          el('b', { text: 'Profile not available' }),
          ' · this project was made with a style profile that is deleted or cannot be read',
        ]),
        el('ul', { class: 'studio-modified__list' }, [
          el('li', { class: 'faint', text: 'The project keeps its look as it is.' }),
        ]),
        el('div', { class: 'studio-modified__actions' }, [
          this.action('Save to profile', 'save-to-profile', () => void this.saveAsNew(), true),
        ]),
      ],
    );
  }

  /** "Modified from <profile>": what changed, and saving or reverting it. */
  private changesBox(applied: { stored: StoredProfile; changes: ProfileChange[] }): HTMLElement {
    const { stored, changes } = applied;
    const action = (label: string, name: string, run: () => void, primary = false) =>
      this.action(label, name, run, primary);
    const listed = changes
      .slice(0, MAX_LISTED_CHANGES)
      .map((change) =>
        el('li', {}, [`${change.label}: `, el('s', { text: change.from }), ` → ${change.to}`]),
      );
    const more = changes.length - listed.length;
    return el('div', { class: 'studio-modified', attrs: { 'data-studio': 'modified' } }, [
      el('div', { class: 'studio-modified__head' }, [
        el('b', { text: 'Modified' }),
        ` from “${stored.profile.manifest.name}” · ${changes.length} change${changes.length === 1 ? '' : 's'}`,
      ]),
      el('ul', { class: 'studio-modified__list' }, [
        ...listed,
        ...(more > 0 ? [el('li', { class: 'faint', text: `and ${more} more` })] : []),
      ]),
      el('div', { class: 'studio-modified__actions' }, [
        action('Save to profile', 'save-to-profile', () => void this.saveTo(stored), true),
        action('Save as new…', 'save-as-new', () => void this.saveAsNew()),
        action('Revert', 'revert-profile', () => void this.applyProfile(stored)),
      ]),
    ]);
  }

  private menu(stored: StoredProfile): HTMLButtonElement {
    const button = el(
      'button',
      {
        class: 'icon-btn icon-btn--sm studio-preset-menu',
        attrs: { type: 'button', 'aria-label': 'Profile actions', 'data-profile-menu': stored.id },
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
      `profile:${stored.id}`,
    );
    return button;
  }

  /**
   * Remembers the preset or profile that new projects start from. A profile without a layout (a
   * thumbnail's style alone) is no look to start a project from.
   */
  private remember(id: string, name: string, parts: ProfileParts): void {
    if (parts.layout !== undefined) rememberPreset({ id, name });
  }

  private fail(error: unknown): void {
    console.error(error);
    this.config.toast(describeError(error), 'error');
  }

  private applyBuiltin(id: string, name: string): void {
    const look = presetLook(id);
    if (look === null) return;
    this.config.state.commit({ ...look, presetId: id, edited: false }, `Apply ${name}`);
    rememberPreset({ id, name });
    // Elements in styles this version does not draw yet are said so, not hidden.
    const fallbacks = presetFallbacks(id);
    this.config.toast(
      fallbacks === 0
        ? `Applied ${name}`
        : `Applied ${name} · ${fallbacks} element${fallbacks === 1 ? '' : 's'} in a style that comes later, shown in the default style for now`,
    );
  }

  /**
   * Applies the parts of `parts`: those of the project as one step of its history, those of the
   * settings to the player. Returns what the user is told besides: the skin the library lacks,
   * if any, and what could not be applied as the profile has it (clips that could not be placed).
   */
  private applyParts(
    parts: ProfileParts,
    presetId: string | null,
    label: string,
  ): { missingSkin: string | null; notes: string[] } {
    const { state } = this.config;
    const prefs = this.config.prefs();
    const notes: string[] = [];
    const project = projectFromParts(parts, state.project, prefs, state.editContext(), (message) =>
      notes.push(message),
    );
    state.commit(presetId === null ? project : { ...project, presetId, edited: false }, label);
    const { prefs: next, missingSkin } = prefsFromParts(parts, prefs, this.skins);
    if (next !== prefs) this.config.applyPrefs(next);
    return { missingSkin, notes };
  }

  /** Tells what was applied, with what came of it besides (a warning when something did). */
  private appliedToast(
    text: string,
    { missingSkin, notes }: { missingSkin: string | null; notes: string[] },
  ): void {
    const told = [
      text,
      ...(missingSkin === null ? [] : [`the skin “${missingSkin}” is not in the library`]),
      ...notes,
    ];
    this.config.toast(told.join(' · '), told.length === 1 ? 'success' : 'warning');
  }

  /** The dialog that applies some of the parts of `stored` to the project. */
  private applyDialog(stored: StoredProfile): void {
    openApplyDialog(stored, (parts) => {
      const chosen = profileWithParts(stored.profile, parts).parts;
      void this.readSkins().then(() => {
        const applied = this.applyParts(
          chosen,
          null,
          `Apply parts of ${stored.profile.manifest.name}`,
        );
        this.appliedToast(
          `Applied ${parts.length} part${parts.length === 1 ? '' : 's'} of ${stored.profile.manifest.name}`,
          applied,
        );
      });
    });
  }

  private async applyProfile(stored: StoredProfile): Promise<void> {
    if (this.skins.length === 0) await this.readSkins();
    const name = stored.profile.manifest.name;
    const applied = this.applyParts(
      stored.profile.parts,
      profilePresetId(stored.id),
      `Apply ${name}`,
    );
    this.remember(profilePresetId(stored.id), name, stored.profile.parts);
    this.appliedToast(`Applied ${name}`, applied);
  }

  /** The preset the look started from, for a new profile's manifest. */
  private basePreset(): string | null {
    const { presetId } = this.config.state.project;
    if (presetId?.startsWith('builtin:') === true) return presetId;
    return this.config.profiles.find(presetId)?.profile.manifest.basePreset ?? null;
  }

  private async saveAsNew(): Promise<void> {
    try {
      const { state } = this.config;
      const base = this.config.profiles.find(state.project.presetId)?.profile.parts;
      const chosen = await chooseLookToSave({
        title: 'Save as style profile',
        action: 'Save',
        name: '',
        project: state.project,
        now: this.nowParts(base),
        context: state.editContext(),
      });
      if (chosen === null) return;
      const name = chosen.name;
      const profile = newProfile(
        name,
        chosen.parts,
        this.appVersion,
        this.basePreset(),
        chosen.files,
      );
      const stored = await call('profiles.save', { id: null, profile });
      await this.config.profiles.refresh();
      this.config.state.commit(
        { presetId: profilePresetId(stored.id), edited: false },
        `Save profile ${name}`,
        false,
      );
      this.remember(profilePresetId(stored.id), name, chosen.parts);
      this.config.toast(`Saved style profile ${name}`, 'success');
    } catch (error) {
      this.fail(error);
    }
  }

  /**
   * The files `parts` use (the layout's and the thumbnail's), as a profile packs them; fails when
   * one is not in the library any more.
   */
  private async packedFiles(parts: ProfileParts): Promise<ProfileAsset[]> {
    const files = profileAssets(parts, await refreshAssets());
    if (files === null) {
      throw new Error(
        'A file of the look (a picture, video or sound) is not in the library any more; choose it again, or remove it.',
      );
    }
    return files;
  }

  /** Saves the look in place of the parts `stored` has. */
  private async saveTo(stored: StoredProfile): Promise<void> {
    try {
      const now = this.nowParts(stored.profile.parts);
      let profile: Profile;
      if (stored.profile.parts.tracks === undefined) {
        profile = profileSavedTo(stored.profile, now, await this.packedFiles(now));
      } else {
        // The saved tracks come from the time line as it is now: the user chooses them again.
        const { state } = this.config;
        const chosen = await chooseLookToSave({
          title: `Save to “${stored.profile.manifest.name}”`,
          action: 'Save',
          name: null,
          project: state.project,
          now,
          context: state.editContext(),
        });
        if (chosen === null) return;
        profile = profileSavedTo(stored.profile, chosen.parts, chosen.files);
      }
      await call('profiles.save', { id: stored.id, profile });
      await this.config.profiles.refresh();
      this.remember(profilePresetId(stored.id), stored.profile.manifest.name, profile.parts);
      this.config.toast(`Saved to ${stored.profile.manifest.name}`, 'success');
    } catch (error) {
      this.fail(error);
    }
  }

  private async rename(stored: StoredProfile): Promise<void> {
    const name = await askProfileName({
      title: 'Rename style profile',
      value: stored.profile.manifest.name,
      action: 'Rename',
    });
    if (name === null || name === stored.profile.manifest.name) return;
    await call('profiles.rename', { id: stored.id, name }).then(
      () => this.config.profiles.refresh(),
      (error: unknown) => this.fail(error),
    );
  }

  private async duplicate(stored: StoredProfile): Promise<void> {
    await call('profiles.duplicate', { id: stored.id }).then(
      () => this.config.profiles.refresh(),
      (error: unknown) => this.fail(error),
    );
  }

  private exportFile(stored: StoredProfile): void {
    openExportDialog(
      stored,
      (parts, author) => call('profiles.exportFile', { id: stored.id, parts, author }),
      (fileName) => this.config.toast(`Saved ${fileName}`, 'success'),
      (error) => this.fail(error),
    );
  }

  private async remove(stored: StoredProfile): Promise<void> {
    if (!(await confirmProfileDelete(stored.profile.manifest.name))) return;
    try {
      await call('profiles.delete', { id: stored.id });
      await this.config.profiles.refresh();
      this.config.toast(`Deleted ${stored.profile.manifest.name}`);
      // The pictures only it used go with it: those of no other profile, project or job.
      await removeUnusedAssets();
    } catch (error) {
      this.fail(error);
    }
  }

  private async pickFile(): Promise<void> {
    try {
      const token = await call('profiles.pickFile', {});
      if (token !== null) await this.importFile(token);
    } catch (error) {
      this.fail(error);
    }
  }

  /** Whether `name` is a style profile's file, by its extension. */
  static isProfileFile(name: string): boolean {
    return name.toLowerCase().endsWith(PROFILE_FILE_EXTENSION);
  }

  /** Imports the dropped `.ordprofile` file `file` (see {@link importFile}). */
  async importDropped(file: File): Promise<void> {
    try {
      await this.importFile(await dropProfileFile(file));
    } catch (error) {
      this.fail(error);
    }
  }

  /**
   * Shows what the `.ordprofile` file `token` names holds (a token of `profiles.pickFile` or
   * `profiles.dropFile`), and imports what the user chooses.
   */
  private async importFile(token: string): Promise<void> {
    let preview: ProfileImportPreview;
    try {
      preview = await call('profiles.previewImport', { token });
    } catch (error) {
      this.fail(error);
      return;
    }
    if (this.skins.length === 0) await this.readSkins();
    openImportDialog(preview, (choice) => this.runImport(token, preview.sha256, choice));
  }

  private async runImport(token: string, sha256: string, choice: ImportChoice): Promise<void> {
    try {
      const { profile, stored } = await call('profiles.import', {
        token,
        sha256,
        parts: choice.parts,
        name: choice.name,
      });
      await this.config.profiles.refresh();
      if (stored === null) {
        const applied = this.applyParts(
          profile.parts,
          null,
          `Apply parts of ${profile.manifest.name}`,
        );
        this.appliedToast(
          `Applied ${choice.parts.length} part${choice.parts.length === 1 ? '' : 's'} of ${profile.manifest.name}`,
          applied,
        );
        return;
      }
      if (choice.apply) await this.applyProfile(stored);
      else this.config.toast(`Imported ${stored.profile.manifest.name}`, 'success');
    } catch (error) {
      this.fail(error);
      throw error;
    }
  }
}
