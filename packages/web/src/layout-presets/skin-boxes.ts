/**
 * Where a skin puts its elements in a horizontal video, for the elements a horizontal layout leaves
 * to the skin and a vertical project gives a box. Only the skin's pictures say it, so a box is
 * known after `measure`, which lets go of the pictures once it has the boxes.
 */

import { DEFAULT_SKIN_ID, REFERENCE_FRAMES } from '@ord/core';
import type { BeatmapSetManifest, LayoutRect, SkinIni } from '@ord/core';
import { lookKey } from '@ord/core/edit';
import type { ElementLook } from '@ord/core/edit';
import { loadPlaySkin } from '../playback/load.ts';
import { ElementLayers } from '../render/hud/element-layers.ts';
import { loadHudFont } from '../render/hud/font.ts';
import { computeLayout } from '../render/layout.ts';
import { loadHudSkinTextures } from '../render/skin-textures.ts';
import type { SkinTextures } from '../render/skin-textures.ts';

/** An element's look with the skin it is drawn with. */
export type SkinnedLook = Readonly<
  ElementLook & { readonly skinId?: string; readonly ignoreBeatmapSkin?: boolean }
>;

/** The pictures of a skin's elements for the project's play. */
export type LoadSkinPictures = (
  skinId: string,
  ignoreBeatmapSkin: boolean,
) => Promise<{ readonly textures: SkinTextures; readonly ini: SkinIni }>;

/** Loads the skins as the play of the set `manifest()` has them. */
export function skinPicturesOf(manifest: () => BeatmapSetManifest): LoadSkinPictures {
  return async (skinId, ignoreBeatmapSkin) => {
    const environment = { skinId, ignoreBeatmapSkin, ignoreBeatmapColours: false };
    const { skin } = await loadPlaySkin(skinId, manifest(), environment);
    await loadHudFont();
    return { textures: await loadHudSkinTextures(skin), ini: skin.ini };
  };
}

const { width, height } = REFERENCE_FRAMES.horizontal;
/** The skin's elements do not depend on the play's hit windows; the parts are made with some. */
const NO_WINDOWS = { hit300: 0, hit100: 0, hit50: 0, missAfter: 0 };

export class SkinBoxes {
  private readonly load: LoadSkinPictures;
  /** The boxes by the key of the look; null: the skin draws nothing of it, or could not be read. */
  private readonly boxes = new Map<string, LayoutRect | null>();
  private readonly unread = new Set<string>();

  constructor(load: LoadSkinPictures) {
    this.load = load;
  }

  /** The box of `look`; null when it has none that is known, undefined before it was measured. */
  boxOf(look: SkinnedLook): Readonly<LayoutRect> | null | undefined {
    return this.boxes.get(lookKey(look));
  }

  /** Whether the skin of `look` could not be read when it was last measured. */
  isUnread(look: SkinnedLook): boolean {
    return this.unread.has(lookKey(look));
  }

  /** Works out the boxes of those of `looks` that are not known, or whose skin could not be read. */
  async measure(looks: readonly SkinnedLook[]): Promise<void> {
    const bySkin = new Map<string, Map<string, SkinnedLook>>();
    for (const look of looks) {
      const key = lookKey(look);
      if (this.boxes.has(key) && !this.unread.has(key)) continue;
      const skin = JSON.stringify([
        look.skinId ?? DEFAULT_SKIN_ID,
        look.ignoreBeatmapSkin ?? false,
      ]);
      const own = bySkin.get(skin) ?? new Map<string, SkinnedLook>();
      own.set(key, look);
      bySkin.set(skin, own);
    }
    await Promise.all([...bySkin.values()].map((own) => this.measureSkin(own)));
  }

  private async measureSkin(looks: ReadonlyMap<string, SkinnedLook>): Promise<void> {
    try {
      const boxes = await this.boxesOf(looks);
      for (const key of looks.keys()) {
        this.boxes.set(key, boxes.get(key) ?? null);
        this.unread.delete(key);
      }
    } catch (error) {
      console.warn('A skin of a layout preset could not be read:', error);
      for (const key of looks.keys()) {
        this.boxes.set(key, null);
        this.unread.add(key);
      }
    }
  }

  private async boxesOf(looks: ReadonlyMap<string, SkinnedLook>): Promise<Map<string, LayoutRect>> {
    const [first] = looks.values();
    const { textures, ini } = await this.load(
      first!.skinId ?? DEFAULT_SKIN_ID,
      first!.ignoreBeatmapSkin ?? false,
    );
    const layers = new ElementLayers(textures, ini, NO_WINDOWS, {
      looks: [...looks].map(([key, look]) => ({ ...look, key })),
    });
    layers.layout({ frame: computeLayout(width, height), resolution: 1 });
    const boxes = new Map<string, LayoutRect>();
    for (const key of looks.keys()) {
      const box = layers.has(key) ? layers.box(key, null) : null;
      if (box !== null) boxes.set(key, box);
    }
    layers.destroy();
    textures.destroy();
    return boxes;
  }
}
