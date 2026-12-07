/**
 * The Skin menu of the top bar, in the playback screen and in the studio: the skin of the project's
 * gameplay clips (`Mixed` when they differ). Choosing one writes it to every clip that has a
 * `Skin` and is not on a locked track (the failure effects, game sound and skin elements too), and
 * takes the `Mod icons` of the clips and the thumbnail that already use a skin to it, as one step
 * of the project's history (`skinChoiceEdit`); clips on text badges stay. It is not a value of its
 * own. The menu is off when every gameplay clip is on a locked track.
 *
 * When the beatmap brings skin elements of its own the menu ends with an "Ignore beatmap skin"
 * checkbox (half ticked when the clips differ), and a marker left of the menu says that the
 * elements are drawn over the skin of some clip. The menu is read again whenever the project
 * changes (`refresh`).
 */

import type { SkinInfo, StyleRegistry } from '@ord/core';

import { el } from '../dom.ts';
import { call } from '../ipc.ts';
import type { StudioProject } from '../project/project.ts';
import { skinChoiceEdit, skinChoiceOf } from '../project/skin-choice.ts';
import type { SkinChoice, SkinChoiceChange, SkinChoicePatch } from '../project/skin-choice.ts';
import { skinOptionLabel, skinOptions } from '../skin/skin-options.ts';
import { icon } from '../ui/icons.ts';
import { Select } from '../ui/select.ts';

export interface SkinMenuConfig {
  /** The project now; null before there is a project (the menu is then off, saying nothing). */
  project(): Readonly<Pick<StudioProject, 'timeline' | 'thumbnail'>> | null;
  /** The styles the project's clips are drawn in (which elements draw the skin or the mod icons). */
  styles(): StyleRegistry;
  /** Whether the beatmap has skin elements of its own (whether or not the clips draw them); false until the playback is loaded. */
  hasBeatmapSkin(): boolean;
  /** Makes `change` one step of the project's history. */
  edit(change: SkinChoiceChange): void;
  /** The list of skins could not be read. */
  onError(error: unknown): void;
}

const MARKER_TIP =
  'The beatmap’s own skin elements are drawn over the chosen skin. To stop it, tick “Ignore beatmap skin” in the Skin menu.';
const CHECKBOX_TIP =
  'Uses only the skin’s images, leaving out the skin elements the beatmap brings.';
/** What the menu says it does (the hover text of the closed menu). */
const SKIN_MENU_TIP =
  'Every clip of this video that has a skin takes the skin you choose, and so do the mod icons and the thumbnail that use a skin, as one step you can undo in the studio. New projects start with the skin in Settings › Playback.';
const LOCKED_TIP = 'The gameplay track is locked';
/** The value shown before there is a project. */
const LOADING = '';

export class SkinMenu {
  readonly element: HTMLElement;
  /** Left of the menu: shown while the beatmap’s skin elements are drawn. */
  readonly marker: HTMLElement;
  private readonly select: Select<string>;
  private readonly config: SkinMenuConfig;
  private skins: readonly SkinInfo[] | null = null;
  /** What the options were last made for, to rebuild them only when it changes. */
  private optionsKey = '';
  private disposed = false;

  constructor(config: SkinMenuConfig) {
    this.config = config;
    this.select = new Select<string>({
      label: 'Skin',
      prefix: 'Skin',
      small: true,
      name: 'player-skin',
      options: [],
      value: null,
      emptyLabel: 'Mixed',
      tip: SKIN_MENU_TIP,
      onChange: (skinId) => this.write({ skinId }),
    });
    this.element = this.select.element;
    this.element.dataset.player = 'skin';
    this.marker = el(
      'span',
      {
        class: 'beatmap-skin-mark',
        attrs: { 'data-player': 'beatmap-skin', 'data-tip': MARKER_TIP, 'aria-label': MARKER_TIP },
      },
      [
        icon('circle-alert', 'sm'),
        el('span', { class: 'beatmap-skin-mark__text', text: 'Using beatmap skin' }),
      ],
    );
    this.marker.hidden = true;
    this.refresh();
    call('library.listSkins', {}).then(
      (skins) => {
        if (this.disposed) return;
        this.skins = skins;
        this.refresh();
      },
      (error: unknown) => {
        if (!this.disposed) config.onError(error);
      },
    );
  }

  /** Writes `patch` to the clips the menu covers, as one step. */
  private write(patch: SkinChoicePatch): void {
    const project = this.config.project();
    if (project === null) return;
    const choice = skinChoiceOf(project.timeline, this.config.styles());
    if (choice.clips.length === 0) return;
    this.config.edit(skinChoiceEdit(choice, patch, project.thumbnail));
  }

  /** Shows what the project's gameplay clips have now. */
  refresh(): void {
    if (this.disposed) return;
    const project = this.config.project();
    if (project === null) {
      this.showLoading();
      return;
    }
    const choice = skinChoiceOf(project.timeline, this.config.styles());
    const key = JSON.stringify([this.skins?.length ?? null, choice.skinId]);
    if (key !== this.optionsKey) {
      this.optionsKey = key;
      this.select.setOptions(this.optionsOf(choice));
    }
    this.select.setValue(choice.skinId);
    this.select.disable(this.disabledReason(choice));
    this.showBeatmapSkin(choice);
  }

  /** Before there is a project: nothing to choose, nothing to say. */
  private showLoading(): void {
    this.optionsKey = '';
    this.select.setOptions([{ value: LOADING, label: '…' }]);
    this.select.setValue(LOADING);
    this.select.disable('');
    this.marker.hidden = true;
    this.select.setFooter(null);
  }

  /** The skins to choose from; the one the clips share is named before the list has come. */
  private optionsOf(choice: SkinChoice): { value: string; label: string }[] {
    const { skinId } = choice;
    if (this.skins === null) return skinId === null ? [] : [{ value: skinId, label: '…' }];
    return skinId === null
      ? this.skins.map((skin) => ({ value: skin.id, label: skinOptionLabel(skin) }))
      : skinOptions(this.skins, skinId);
  }

  /** Why the menu is off; null while it can be used. The hover text of a menu that is on says what it does. */
  private disabledReason(choice: SkinChoice): string | null {
    if (choice.locked) return LOCKED_TIP;
    return choice.clips.length === 0 ? 'The video has no gameplay clip' : null;
  }

  /** The marker and the checkbox for what the beatmap has and what the clips draw. */
  private showBeatmapSkin(choice: SkinChoice): void {
    const hasBeatmapSkin = this.config.hasBeatmapSkin();
    this.marker.hidden = !(hasBeatmapSkin && choice.drawsBeatmapSkin);
    this.select.setFooter(
      hasBeatmapSkin && choice.clips.length > 0
        ? {
            label: 'Ignore beatmap skin',
            checked: choice.ignoreBeatmapSkin === true,
            mixed: choice.ignoreBeatmapSkin === null,
            tip: CHECKBOX_TIP,
            name: 'ignore-beatmap-skin',
            onToggle: (ignored) => this.write({ ignoreBeatmapSkin: ignored }),
          }
        : null,
    );
  }

  dispose(): void {
    this.disposed = true;
    this.select.destroy();
  }
}
