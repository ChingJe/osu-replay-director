/**
 * Draws a scene from a style pack (`PackRenderer`) at any instant of the scene, for the player's
 * preview and the export alike: a pure function of the moment, the clip's length, the play's
 * scene data, the pack's options and the theme, with nothing kept from one frame to the next.
 *
 * The pictures a card can show are the player's avatar, the beatmap's background and the files of
 * the library its `asset` options name (the window's `AssetMedia`, as the HUD's elements use
 * it; a card shows a picture's first frame).
 *
 * The pack's box is the 1920 × 1080 frame; a frame of another shape keeps the card at the frame's
 * height, centred. The pack runs on the scene's clock (`sceneClock`):
 * a clip shorter than the pack's natural length runs its time faster, so that everything it does
 * still happens, while the card's own entrance and exit (`cardLook`) keep their real length. The
 * scene is transparent: whatever lies under it shows (the beatmap's picture is a clip of its own).
 */

import { framedSitesOf, registerFramedSites } from '../render/pack/framed-sites.ts';
import { Container } from 'pixi.js';
import type { Texture } from 'pixi.js';
import { sceneClock, scenePlayData, sceneTimingOf, sceneValues } from '@ord/core';
import type {
  ComponentTheme,
  FrameScope,
  ImageRef,
  OptionValues,
  ResolvedSceneTiming,
  SceneClock,
  SceneData,
  SceneTiming,
  StylePackManifest,
  Value,
} from '@ord/core';
import { loadHudFont } from '../render/hud/font.ts';
import { windowAssetMedia } from '../render/media/asset-media.ts';
import type { AssetMedia, Picture } from '../render/media/asset-media.ts';
import { pictureKey } from '../render/media/pictures.ts';
import { PackRenderer } from '../render/pack/pack-renderer.ts';
import type { PackSource } from '../render/pack/pack-resources.ts';
import type { DrawablePicture } from '../render/pack/pack-view.ts';
import { loadTexture } from './scene-images.ts';
import type { SceneView } from './scene-view.ts';
import { cardLook } from './scene-timing.ts';

/** The frame a scene's pack is drawn in: the whole frame at the reference size. */
const FRAME = { width: 1920, height: 1080 } as const;

/** The pictures a scene's pack can show: the player's avatar and the beatmap's background. */
export interface ScenePictures {
  readonly avatar: Texture | null;
  readonly background: Texture | null;
}

/** A pack of a scene: one whose manifest has its `scene`. */
export interface ScenePackSource extends PackSource {
  readonly manifest: StylePackManifest & { scene: SceneTiming };
}

export interface ScenePackViewInit {
  readonly pack: Readonly<ScenePackSource>;
  readonly options: OptionValues;
  readonly theme: Readonly<ComponentTheme>;
  readonly data: SceneData;
  readonly images: ScenePictures;
  /** Where the library's files come from; the window's media unless a test gives its own. */
  readonly media?: AssetMedia;
  /** The key of the clip's look: the frames of its framed pictures are listed under it. */
  readonly siteKey?: string | undefined;
}

/**
 * Takes out of `values` the pictures that are not there: a picture that cannot be drawn (the
 * avatar did not load, or is not drawn at all) is no picture, so a card shows what it shows for a
 * player who has none (the stand-in avatar) or a beatmap without a background.
 */
export function withoutMissingPictures(
  values: Map<string, Value>,
  images: { readonly avatar: unknown; readonly background: unknown },
): void {
  // Only the website's picture can be missing; one of the user's own is held by the library's media.
  const avatar = values.get('player.avatar') as ImageRef | null | undefined;
  if (images.avatar === null && avatar?.source === 'avatar') {
    values.set('player.avatar', null);
  }
  if (images.background === null) values.set('beatmap.background', null);
}

/**
 * What a frame of a scene's pack reads at one moment of its clock: the scene's values with the
 * clock's time and length, the time, and the scene's events. Fills the scope of the renderer
 * (`values` is changed: it holds the clock's two values).
 */
export function sceneFill(
  values: Map<string, Value>,
  clock: SceneClock,
): (scope: FrameScope) => void {
  return (scope) => {
    values.set('scene.time', clock.time);
    values.set('scene.length', clock.length);
    scope.values = values;
    scope.time = clock.time;
    scope.play = scenePlayData(clock.exitAt);
  };
}

export class ScenePackView implements SceneView {
  readonly display = new Container();
  private readonly card = new Container();
  private readonly renderer: PackRenderer;
  private readonly timing: ResolvedSceneTiming;
  private readonly values: Map<string, Value>;
  private readonly textures: Texture[];
  private readonly media: AssetMedia;
  /** The library's files and the website's pictures the pack shows, by key: held until the view is destroyed. */
  private readonly held = new Map<string, Picture>();
  /** Frame pixels per reference pixel. */
  private frameScale = 1;

  /** Takes this view's framed pictures out of the list of frames (see `framed-sites.ts`). */
  private unlisted: (() => void) | null = null;

  constructor({ pack, options, theme, data, images, media, siteKey }: ScenePackViewInit) {
    this.media = media ?? windowAssetMedia();
    this.timing = sceneTimingOf(pack.manifest);
    this.values = sceneValues(data);
    withoutMissingPictures(this.values, images);
    this.textures = [images.avatar, images.background].filter(
      (texture): texture is Texture => texture !== null,
    );
    this.renderer = new PackRenderer({
      pack,
      options,
      theme,
      pictures: (ref) => this.pictureOf(ref, images),
      onReady: () => {},
    });
    this.renderer.resize(FRAME.width, FRAME.height);
    if (siteKey !== undefined) {
      this.unlisted = registerFramedSites(siteKey, () =>
        framedSitesOf(this.renderer.nodes, { width: FRAME.width, height: FRAME.height }),
      );
    }
    this.card.addChild(this.renderer.display);
    this.display.addChild(this.card);
  }

  /**
   * The pictures of the scene: the avatar, the beatmap's background and the library's files. A
   * file that is not loaded (yet), or that the library lacks, draws nothing; the preview draws
   * again when it is there.
   */
  private pictureOf(ref: ImageRef, images: ScenePictures): DrawablePicture | null {
    let texture: Texture | null = null;
    if (ref.source === 'avatar') texture = images.avatar;
    else if (ref.source === 'beatmap') texture = images.background;
    else if (ref.source === 'library' || ref.source === 'picture') {
      // The library's files by hash, and the website's downloaded pictures by hash (a cover, a
      // badge, a beatmap's card cover): both are held until the view is destroyed.
      const key = ref.source === 'picture' ? pictureKey(ref.id) : ref.id;
      let picture = this.held.get(key);
      if (picture === undefined) {
        picture = this.media.use(key);
        this.held.set(key, picture);
      }
      texture = picture.textureAt(0);
    }
    return texture === null ? null : { texture, slice: null };
  }

  /** Resolves once the pack's own pictures and fonts have loaded. */
  get ready(): Promise<void> {
    return this.renderer.ready;
  }

  layout(frame: { width: number; height: number }): void {
    this.frameScale = frame.height / FRAME.height;
    this.card.pivot.set(FRAME.width / 2, FRAME.height / 2);
    this.card.position.set(frame.width / 2, frame.height / 2);
    this.renderer.layout(frame, 1);
  }

  update(sceneTime: number, duration: number): void {
    const clock = sceneClock(this.timing, sceneTime, duration);
    const look = cardLook({ inMs: this.timing.in, outMs: this.timing.out }, sceneTime, duration);
    this.card.alpha = look.alpha;
    this.card.scale.set(this.frameScale * look.scale);
    this.renderer.frame(sceneFill(this.values, clock), sceneTime);
  }

  destroy(): void {
    this.unlisted?.();
    this.renderer.destroy();
    this.display.destroy({ children: true });
    for (const texture of this.textures) texture.destroy(true);
    for (const picture of this.held.values()) this.media.release(picture);
    this.held.clear();
  }
}

/**
 * Loads the pictures a scene needs and the pack's own, and creates its view. `images` are the
 * library's addresses of the avatar and of the beatmap's background (null where there is none).
 */
export async function createScenePackView(
  init: Omit<ScenePackViewInit, 'images'>,
  images: { readonly avatar: string | null; readonly background: string | null },
): Promise<ScenePackView> {
  const [avatar, background, fonts] = await Promise.allSettled([
    loadTexture(images.avatar),
    loadTexture(images.background),
    loadHudFont(),
  ]);
  const loaded: ScenePictures = {
    avatar: avatar.status === 'fulfilled' ? avatar.value : null,
    background: background.status === 'fulfilled' ? background.value : null,
  };
  const release = (): void => {
    loaded.avatar?.destroy(true);
    loaded.background?.destroy(true);
  };
  if (fonts.status === 'rejected') {
    release();
    throw fonts.reason;
  }
  let view: ScenePackView;
  try {
    view = new ScenePackView({ ...init, images: loaded });
  } catch (error) {
    release();
    throw error;
  }
  try {
    await view.ready;
  } catch (error) {
    view.destroy();
    throw error;
  }
  return view;
}
