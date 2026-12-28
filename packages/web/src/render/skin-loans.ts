/** The skin images drawn with one WebGL context, lent to the renderers and the elements that draw them. */

import type { SkinResolver } from '../skin/types.ts';
import { loadHudSkinTextures, loadSkinTextures } from './skin-textures.ts';
import type { SkinTextures } from './skin-textures.ts';

/** Every image of a skin, or those the HUD's parts draw. */
type ImageSet = 'whole' | 'hud';

const LOAD = { whole: loadSkinTextures, hud: loadHudSkinTextures } as const;

/** A skin as it was loaded for a play of the video's beatmap. */
export interface LoadedSkin {
  readonly skin: SkinResolver;
  readonly skinId: string;
  /** Whether the skin elements of the beatmap's folder were left out of `skin`. */
  readonly ignoresBeatmapSkin: boolean;
}

interface Lent {
  readonly loading: Promise<SkinTextures>;
  /** Null until they are loaded. */
  textures: SkinTextures | null;
  borrowers: number;
}

/** Lends each set of images loaded once; the last borrower's `destroy` lets go of them. */
export class SkinLoans {
  private readonly lent = new Map<string, Lent>();

  /** What the images on loan take decoded, bytes. */
  get bytes(): number {
    let sum = 0;
    for (const { textures } of this.lent.values()) sum += textures?.bytes ?? 0;
    return sum;
  }

  /** How many sets of images are on loan. */
  get size(): number {
    return this.lent.size;
  }

  /** The images of `loaded`; the borrower's own to destroy. */
  async borrow(
    { skin, skinId, ignoresBeatmapSkin }: LoadedSkin,
    set: ImageSet,
  ): Promise<SkinTextures> {
    const key = JSON.stringify([set, skinId, ignoresBeatmapSkin]);
    const lent = this.lent.get(key) ?? this.load(key, LOAD[set](skin));
    lent.borrowers++;
    let textures: SkinTextures;
    try {
      textures = await lent.loading;
    } catch (error) {
      if (this.lent.get(key) === lent) this.lent.delete(key);
      throw error;
    }
    let held = true;
    return {
      ...textures,
      destroy: () => {
        if (!held) return;
        held = false;
        lent.borrowers--;
        if (lent.borrowers > 0) return;
        this.lent.delete(key);
        textures.destroy();
      },
    };
  }

  private load(key: string, loading: Promise<SkinTextures>): Lent {
    const lent: Lent = { loading, textures: null, borrowers: 0 };
    this.lent.set(key, lent);
    loading.then(
      (textures) => (lent.textures = textures),
      () => {},
    );
    return lent;
  }
}
