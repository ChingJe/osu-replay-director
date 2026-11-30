/**
 * The skin menu of the player's top bar: every skin of the library, the one
 * playing selected. Choosing another reloads the playback with it (see
 * `mountPlayback`), so that the change shows at once.
 *
 * When the beatmap brings skin elements of its own the menu ends with an "Ignore beatmap skin"
 * checkbox, and a marker left of the menu says that they are drawn over the skin. Both follow
 * the look the playback is loaded with: changing it loads the playback again, with a new menu.
 */

import { el } from '../dom.ts';
import { icon } from '../ui/icons.ts';
import { call } from '../ipc.ts';
import { Select } from '../ui/select.ts';
import { skinOptions } from '../skin/skin-options.ts';

export interface SkinMenuConfig {
  /** The skin playing. */
  readonly skinId: string;
  /** Another skin was chosen. */
  onChange(skinId: string): void;
  /** The list of skins could not be read. */
  onError(error: unknown): void;
  /** "Ignore beatmap skin" was ticked or cleared. */
  onIgnoreBeatmapSkin(ignored: boolean): void;
}

/** Whether the beatmap has skin elements, and whether the playback leaves them out. */
export interface BeatmapSkinState {
  readonly present: boolean;
  readonly ignored: boolean;
}

const MARKER_TIP =
  'The beatmap’s own skin elements are drawn over the chosen skin. To stop it, tick “Ignore beatmap skin” in the Skin menu.';
const CHECKBOX_TIP =
  'Uses only the skin’s images, leaving out the skin elements the beatmap brings.';

export class SkinMenu {
  readonly element: HTMLElement;
  /** Left of the menu: shown while the beatmap’s skin elements are drawn. */
  readonly marker: HTMLElement;
  private readonly select: Select<string>;
  private readonly onIgnore: (ignored: boolean) => void;
  private disposed = false;

  constructor(config: SkinMenuConfig) {
    this.select = new Select<string>({
      label: 'Skin',
      prefix: 'Skin',
      small: true,
      name: 'player-skin',
      // Named once the list is there.
      options: [{ value: config.skinId, label: '…' }],
      value: config.skinId,
      onChange: (skinId) => {
        if (skinId !== config.skinId) config.onChange(skinId);
      },
    });
    this.element = this.select.element;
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
    this.onIgnore = config.onIgnoreBeatmapSkin;
    this.element.dataset.player = 'skin';
    call('library.listSkins', {}).then(
      (skins) => {
        if (this.disposed) return;
        this.select.setOptions(skinOptions(skins, config.skinId));
        this.select.setValue(config.skinId);
      },
      (error: unknown) => {
        if (!this.disposed) config.onError(error);
      },
    );
  }

  /** Shows the marker and the checkbox for what the loaded playback has. */
  setBeatmapSkin(state: BeatmapSkinState): void {
    this.marker.hidden = !(state.present && !state.ignored);
    this.select.setFooter(
      state.present
        ? {
            label: 'Ignore beatmap skin',
            checked: state.ignored,
            tip: CHECKBOX_TIP,
            name: 'ignore-beatmap-skin',
            onToggle: this.onIgnore,
          }
        : null,
    );
  }

  dispose(): void {
    this.disposed = true;
    this.select.destroy();
  }
}
