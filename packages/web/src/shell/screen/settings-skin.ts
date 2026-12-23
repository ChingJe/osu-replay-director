import type { SkinInfo, SkinPresence } from '@ord/core';
import { DEFAULT_PREFS } from '../../prefs/prefs.ts';
import { askForSkins } from '../../skin/absent-skins.ts';
import { pickSkin } from './library-model.ts';

export interface SettingsSkinHost {
  chosen(): string;
  change(skinId: string): void;
}

/** Whether a skin that is not listed is gone, or was never listed by a source that is read. */
const isLost = (skin: SkinPresence): boolean =>
  skin.state === 'gone' ||
  (skin.state === 'away' && skin.name === null && skin.reason !== 'reading');

/** The skin of the settings: the default one takes its place once it is lost, not while it is away. */
export class SettingsSkin {
  private readonly host: SettingsSkinHost;
  private lists = 0;

  constructor(host: SettingsSkinHost) {
    this.host = host;
  }

  /** The library lists the skins `skins` now. */
  async listed(skins: readonly SkinInfo[]): Promise<void> {
    const list = ++this.lists;
    const chosen = this.host.chosen();
    const other = pickSkin(skins, chosen, DEFAULT_PREFS.skinId);
    if (other === null || other === chosen) return;
    const found = (await askForSkins([chosen]))?.get(chosen);
    if (list !== this.lists || this.host.chosen() !== chosen) return;
    if (found !== undefined && isLost(found)) this.host.change(other);
  }
}
