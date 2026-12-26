/**
 * The renderers that draw the plays of a video. A playfield clip draws with its own skin, so one
 * video can have plays in several skins: one renderer for each distinct **skin environment** (the
 * skin, and whether the beatmap's own skin elements and colours are left out; see
 * `SkinEnvironment`), made when a clip first needs it and let go of when no clip does. All of them
 * draw with one WebGL context, the host's: the picture of every play lands in the textures of the
 * one composition.
 *
 * The host is the renderer the playback was loaded with (the video's first playfield's
 * environment): it owns the context and the canvas, draws the failure effect and gives the
 * elements their skin images, so it stays until the video is taken down. How a play is shown that
 * is not a matter of what is loaded (the cursor's size, whether 300s show) is the clip's, set on
 * the renderer before each draw.
 */

import { skinEnvironmentKey, skinEnvironmentOf } from '@ord/core/edit';
import type { PlayfieldLook, SkinEnvironment } from '@ord/core/edit';
import { loadHudFont } from '../render/hud/font.ts';
import { createSkinSource } from '../render/skin-source.ts';
import { loadHudSkinTextures } from '../render/skin-textures.ts';
import type { SkinTextures } from '../render/skin-textures.ts';
import type { GameRenderer } from '../render/renderer.ts';
import type { SkinSource } from '../render/types.ts';
import { skinNotLoaded } from '../library/skin-name.ts';
import { logToApp } from '../page-log.ts';
import { loadPlaySkin } from '../playback/load.ts';
import type { PlayParts } from '../playback/playback-setup.ts';
import { createEnvironmentGame } from './plan-renderer.ts';

/** What the renderers of the other environments are made from. */
export interface PlayGamesInput {
  /** The element the host's canvas is in (a shared renderer has none of its own). */
  readonly container: HTMLElement;
  readonly play: Pick<PlayParts, 'data' | 'rules'>;
  /**
   * The renderers of another play of the same beatmap: the images of the skins they have are drawn
   * from them. They are let go of after these.
   */
  readonly beside?: PlayGames | undefined;
  /** The video's size; absent for the player's renderers, which are laid out in its container. */
  readonly size?: { readonly width: number; readonly height: number } | undefined;
  /** Told why an environment could not be loaded (its plays are drawn in the host's skin). */
  readonly onProblem?: (message: string, skinId: string, error: unknown) => void;
}

/** A skin only skin elements use: what their parts draw from it, and nothing of a playfield. */
interface LoadedImages {
  readonly skin: SkinSource;
  /** What the textures take decoded, bytes. */
  readonly bytes: number;
  destroy(): void;
}

/** What `PlayGames.of` answered for one look object: what it asked with and the answer. */
interface Found {
  skinId: string;
  ignoreBeatmapSkin: boolean;
  ignoreBeatmapColours: boolean;
  /** The `PlayGames.version` it was made at. */
  version: number;
  game: GameRenderer;
}

export class PlayGames {
  /** The renderer of the environment the playback was loaded with: the video's first playfield. */
  readonly host: GameRenderer;
  private readonly hostKey: string;
  private readonly input: PlayGamesInput;
  /** The environments loaded, by key (the host's included). */
  private readonly loaded = new Map<string, GameRenderer>();
  /** Counts the changes of `loaded`: an answer of `of` made at another count is out of date. */
  private version = 0;
  /** What `of` answered for each look object it was asked with (the clips keep theirs), so that asking every frame makes no key. */
  private readonly found = new WeakMap<object, Found>();
  /** The skins only skin elements use, by environment key: their pictures, no renderer. */
  private readonly images = new Map<string, LoadedImages>();
  private wantedImages = new Set<string>();
  /** Loads under way, by key. */
  private readonly loading = new Map<string, Promise<void>>();
  private readonly loadingImages = new Map<string, Promise<void>>();
  /** The environments that could not be loaded: not tried again until no clip needs them. */
  private readonly failed = new Set<string>();
  /** The skins whose pictures could not be loaded (apart from `failed`: a renderer may still be made). */
  private readonly failedImages = new Set<string>();
  /** What a swap replaced, to be destroyed once the parts that were made with it are made again. */
  private readonly retired: (() => void)[] = [];
  private wanted = new Set<string>();
  private disposed = false;

  constructor(
    host: GameRenderer,
    hostEnvironment: Readonly<SkinEnvironment>,
    input: PlayGamesInput,
  ) {
    this.host = host;
    this.input = input;
    this.hostKey = skinEnvironmentKey(hostEnvironment);
    this.loaded.set(this.hostKey, host);
  }

  /**
   * The renderer that draws a play with `look`: its environment's when that is loaded, else the
   * host's (an environment under way, or one that could not be loaded, shows in the host's skin).
   */
  of(look: Readonly<PlayfieldLook>): GameRenderer {
    const { skinId, ignoreBeatmapSkin, ignoreBeatmapColours } = look;
    const known = this.found.get(look);
    if (
      known !== undefined &&
      known.version === this.version &&
      known.skinId === skinId &&
      known.ignoreBeatmapSkin === ignoreBeatmapSkin &&
      known.ignoreBeatmapColours === ignoreBeatmapColours
    ) {
      return known.game;
    }
    const game = this.loaded.get(skinEnvironmentKey(skinEnvironmentOf(look))) ?? this.host;
    // A look object that was asked with before is answered again in place, so that a look edited
    // in place (or a renderer loaded since) makes no new record either.
    if (known === undefined) {
      this.found.set(look, {
        skinId,
        ignoreBeatmapSkin,
        ignoreBeatmapColours,
        version: this.version,
        game,
      });
    } else {
      known.skinId = skinId;
      known.ignoreBeatmapSkin = ignoreBeatmapSkin;
      known.ignoreBeatmapColours = ignoreBeatmapColours;
      known.version = this.version;
      known.game = game;
    }
    return game;
  }

  /** The images of `environment`'s skin, where a renderer has them loaded. */
  texturesOf(environment: Readonly<SkinEnvironment>): SkinTextures | undefined {
    return this.loaded.get(skinEnvironmentKey(environment))?.skin.textures;
  }

  /** Whether a play with `look` is drawn in its own environment. */
  ready(look: Readonly<PlayfieldLook>): boolean {
    return this.loaded.has(skinEnvironmentKey(skinEnvironmentOf(look)));
  }

  /**
   * The loaded skin of `environment`, for a HUD part that draws its pictures (`VideoLook.skinOf`);
   * null where the host's skin serves (it is the host's environment, or none is loaded for it: one
   * that is on its way, or could not be loaded, shows in the host's skin).
   */
  skinOf(environment: Readonly<SkinEnvironment>): SkinSource | null {
    const key = skinEnvironmentKey(environment);
    const game = this.loaded.get(key);
    if (game !== undefined) return game === this.host ? null : game.skin;
    return this.images.get(key)?.skin ?? null;
  }

  /**
   * What the skins of the environments loaded besides the host's take decoded, bytes (the host's
   * skin is the one the video has always had, and is not counted).
   */
  get extraBytes(): number {
    let sum = 0;
    for (const [key, game] of this.loaded) if (key !== this.hostKey) sum += game.skinBytes;
    for (const each of this.images.values()) sum += each.bytes;
    return sum;
  }

  /** How many environments are loaded now (the host's included). */
  get size(): number {
    return this.loaded.size;
  }

  /** How many skins are loaded for their pictures only (no renderer, host's excluded). */
  get imageSkins(): number {
    return this.images.size;
  }

  /**
   * Makes the renderers of `environments` that are not there, and lets go of the others (the
   * host's stays); loads the pictures of the skins `elementsOnly` names (those only skin elements
   * use: no renderer) the same way. Resolves to whether anything was made or let go of, once the
   * loads started have ended; an environment that cannot be loaded is told (`onProblem`) and
   * drawn in the host's skin.
   */
  async ensure(
    environments: readonly SkinEnvironment[],
    elementsOnly: readonly SkinEnvironment[] = [],
  ): Promise<boolean> {
    if (this.disposed) return false;
    const keys = new Map(environments.map((env) => [skinEnvironmentKey(env), env]));
    const imageKeys = new Map(
      elementsOnly
        .map((env): [string, SkinEnvironment] => [skinEnvironmentKey(env), env])
        // A renderer of the environment, or the host's, already has the pictures.
        .filter(([key]) => !keys.has(key) && key !== this.hostKey),
    );
    this.wanted = new Set(keys.keys());
    this.wantedImages = new Set(imageKeys.keys());
    for (const key of this.failed) if (!this.wanted.has(key)) this.failed.delete(key);
    for (const key of this.failedImages)
      if (!this.wantedImages.has(key)) this.failedImages.delete(key);
    // What a swap replaced last time is no one's any more: the parts were made again since.
    this.flushRetired();
    let changed = false;
    for (const [key, each] of this.images) {
      if (this.wantedImages.has(key)) continue;
      // The pictures of an environment a renderer is on its way to replace stay until it is
      // loaded: the parts made with them are still drawn.
      if (this.wanted.has(key) && !this.loaded.has(key) && !this.failed.has(key)) continue;
      this.images.delete(key);
      each.destroy();
      changed = true;
    }
    for (const [key, game] of this.loaded) {
      if (key === this.hostKey || this.wanted.has(key)) continue;
      // The same the other way: the renderer stays until the pictures that replace it are loaded.
      if (this.wantedImages.has(key) && !this.images.has(key) && !this.failedImages.has(key)) {
        continue;
      }
      this.loaded.delete(key);
      this.version++;
      game.destroy();
      changed = true;
    }
    const making: Promise<void>[] = [];
    for (const [key, environment] of keys) {
      if (this.loaded.has(key) || this.failed.has(key)) continue;
      let load = this.loading.get(key);
      if (load === undefined) {
        load = this.load(key, environment).finally(() => this.loading.delete(key));
        this.loading.set(key, load);
        changed = true;
      }
      making.push(load);
    }
    for (const [key, environment] of imageKeys) {
      if (this.images.has(key) || this.failedImages.has(key)) continue;
      let load = this.loadingImages.get(key);
      if (load === undefined) {
        load = this.loadImages(key, environment).finally(() => this.loadingImages.delete(key));
        this.loadingImages.set(key, load);
        changed = true;
      }
      making.push(load);
    }
    await Promise.all(making);
    return changed;
  }

  private flushRetired(): void {
    for (const destroy of this.retired.splice(0)) destroy();
  }

  /** Loads the pictures a skin element draws from `environment`'s skin, without a renderer. */
  private async loadImages(key: string, environment: SkinEnvironment): Promise<void> {
    const { play } = this.input;
    try {
      const { skin } = await loadPlaySkin(environment.skinId, play.data.manifest, environment);
      const { beside } = this.input;
      const shared = beside?.texturesOf(environment) ?? beside?.images.get(key)?.skin.textures;
      const textures = shared ?? (await loadHudSkinTextures(skin));
      const destroy = (): void => {
        if (shared === undefined) textures.destroy();
      };
      // Nothing wants it any more (the clips changed while it loaded), or the video is down.
      if (this.disposed || !this.wantedImages.has(key)) {
        destroy();
        return;
      }
      // On the GPU now, as a renderer's are: the first draw costs nothing.
      for (const source of textures.sources) this.host.pixiRenderer.texture.initSource(source);
      this.images.set(key, {
        skin: createSkinSource(textures, skin.ini),
        bytes: shared === undefined ? textures.bytes : 0,
        destroy,
      });
      // A renderer of this environment that these pictures replace is let go of after the parts
      // are made from the pictures (`retired`), not under them.
      const replaced = this.loaded.get(key);
      if (replaced !== undefined && key !== this.hostKey && !this.wanted.has(key)) {
        this.loaded.delete(key);
        this.retired.push(() => replaced.destroy());
      }
      this.version++;
    } catch (error) {
      if (this.disposed || !this.wantedImages.has(key)) return;
      logToApp('warn', `The skin ${environment.skinId} of the video could not be loaded.`, error);
      this.failedImages.add(key);
      this.input.onProblem?.(
        skinNotLoaded(environment.skinId, 'its elements are drawn in another skin'),
        environment.skinId,
        error,
      );
    }
  }

  private async load(key: string, environment: SkinEnvironment): Promise<void> {
    const { play, size, container, beside } = this.input;
    try {
      const { skin } = await loadPlaySkin(environment.skinId, play.data.manifest, environment);
      await loadHudFont();
      const look: PlayfieldLook = {
        ...environment,
        cursorSize: 1,
        automaticCursorSize: false,
        hideHit300: false,
      };
      const game = await createEnvironmentGame(this.host, {
        container,
        play,
        size,
        skin,
        look,
        sharedTextures: beside?.texturesOf(environment),
      });
      // Nothing wants it any more (the clips changed while it loaded), or the video is down.
      if (this.disposed || !this.wanted.has(key)) {
        game.destroy();
        return;
      }
      this.loaded.set(key, game);
      // Pictures of this environment that the renderer replaces: let go of after the parts are
      // made from the renderer's skin.
      const replaced = this.images.get(key);
      if (replaced !== undefined) {
        this.images.delete(key);
        this.retired.push(() => replaced.destroy());
      }
      this.version++;
    } catch (error) {
      logToApp('warn', `The skin ${environment.skinId} of the video could not be loaded.`, error);
      this.failed.add(key);
      this.input.onProblem?.(
        skinNotLoaded(environment.skinId, 'its plays are drawn in another skin'),
        environment.skinId,
        error,
      );
    }
  }

  /** Forgets the cursor trail and the shakes of shot `index` in every renderer (its playback started over). */
  resetShot(index: number): void {
    for (const game of this.loaded.values()) game.resetShot(index);
  }

  /** Lets go of every renderer but the host's, which the caller owns (it made it). */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const [key, game] of this.loaded) if (key !== this.hostKey) game.destroy();
    this.loaded.clear();
    for (const each of this.images.values()) each.destroy();
    this.images.clear();
    this.flushRetired();
    this.version++;
  }
}
