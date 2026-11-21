/**
 * Draws a scene from a style pack (`PackRenderer`) at any instant of the scene, for the player's
 * preview and the export alike: a pure function of the moment, the clip's length, the play's
 * scene data, the pack's options and the theme, with nothing kept from one frame to the next.
 *
 * The pack's box is the 1920 × 1080 frame; a frame of another shape keeps the card at the frame's
 * height, centred, as the scenes always were. The pack runs on the scene's clock (`sceneClock`):
 * a clip shorter than the pack's natural length runs its time faster, so that everything it does
 * still happens, while the card's own entrance and exit (`cardLook`) keep their real length. The
 * scene is transparent: whatever lies under it shows (the beatmap's picture is a clip of its own).
 */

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
  /** Frame pixels per reference pixel. */
  private frameScale = 1;

  constructor({ pack, options, theme, data, images }: ScenePackViewInit) {
    this.timing = sceneTimingOf(pack.manifest);
    this.values = sceneValues(data);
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
    this.card.addChild(this.renderer.display);
    this.display.addChild(this.card);
  }

  /** The pictures of the scene: the avatar and the beatmap's background; nothing else is in a scene. */
  private pictureOf(ref: ImageRef, images: ScenePictures): DrawablePicture | null {
    const texture =
      ref.source === 'avatar' ? images.avatar : ref.source === 'beatmap' ? images.background : null;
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
    this.renderer.destroy();
    this.display.destroy({ children: true });
    for (const texture of this.textures) texture.destroy(true);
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
