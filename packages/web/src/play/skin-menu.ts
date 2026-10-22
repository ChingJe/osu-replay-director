/**
 * The skin menu of the player's top bar: every skin of the library, the one
 * playing selected. Choosing another reloads the playback with it (see
 * `mountPlayback`), so that the change shows at once.
 */

import { parseLibraryId } from '@ord/core';
import type { SkinInfo } from '@ord/core';
import { call } from '../library/ipc.ts';
import { Select } from '../ui/select.ts';
import type { SelectOption } from '../ui/select.ts';

/** A skin as the menu names it: built-in and osu!'s own skins say so. */
export function skinOptionLabel(skin: SkinInfo): string {
  if (skin.builtin) return `${skin.name} (built-in)`;
  const source = parseLibraryId(skin.id)?.source;
  return skin.readOnly && source !== undefined ? `${skin.name} (osu! ${source})` : skin.name;
}

/**
 * The menu's options: every skin, by its label. A selected skin missing from the list (it was
 * removed meanwhile) stays, so that the menu still names what plays.
 */
export function skinOptions(skins: readonly SkinInfo[], selected: string): SelectOption<string>[] {
  const options = skins.map((skin) => ({ value: skin.id, label: skinOptionLabel(skin) }));
  if (!skins.some((skin) => skin.id === selected)) {
    options.unshift({ value: selected, label: parseLibraryId(selected)?.id ?? selected });
  }
  return options;
}

export interface SkinMenuConfig {
  /** The skin playing. */
  readonly skinId: string;
  /** Another skin was chosen. */
  onChange(skinId: string): void;
  /** The list of skins could not be read. */
  onError(error: unknown): void;
}

export class SkinMenu {
  readonly element: HTMLElement;
  private readonly select: Select<string>;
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

  dispose(): void {
    this.disposed = true;
    this.select.destroy();
  }
}
