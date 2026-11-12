/**
 * Draws a scene (`SceneTemplate` with its `SceneData`) with PixiJS at any instant of the scene,
 * for the player's preview and the export alike: a pure function of the scene time (no real-time
 * animation), laid out in the 1920x1080 frame and scaled to the output's height like the
 * widgets. Text and colours follow the video's component theme; the one image is the player's
 * avatar (a blob URL of `osuApi.avatar`). Elements whose data is missing are not drawn.
 *
 * The card is transparent: it draws no background, so whatever lies under it shows (the beatmap's
 * picture is a clip of its own on the time line). The card (everything the template places) fades
 * and grows in over `inMs` and fades out over the last `outMs`, and each element appears by its
 * own motion (see `scene-timing.ts`). A frame of another shape keeps the card at the frame's
 * height, centred.
 */

import { Container, Text, Texture } from 'pixi.js';
import type { ComponentTheme, SceneData, SceneLook, SceneRect, SceneTemplate } from '@ord/core';
import { fetchOk } from '../fetch.ts';
import { loadHudFont } from '../render/hud/font.ts';
import { createElementView } from './scene-elements.ts';
import { arrangeScene } from './scene-layout.ts';
import { elementShown } from './scene-rules.ts';
import { scenePalette } from './scene-style.ts';
import type { ElementView } from './scene-style.ts';
import { cardLook, motionLook, motionProgress, templateTime } from './scene-timing.ts';

export interface SceneView {
  /** What the scene draws, in the frame's pixels; the caller puts it on its stage. */
  readonly display: Container;
  /** Lays the scene out for an output frame of this size. */
  layout(frame: { width: number; height: number }): void;
  /** Shows the scene at `sceneTime` (ms since its start) of a scene lasting `duration` ms. */
  update(sceneTime: number, duration: number): void;
  destroy(): void;
}

const FRAME = { width: 1920, height: 1080 } as const;

/**
 * Loads an image into a texture; null when there is none or it cannot be read. Fetched rather
 * than given to an `<img>`: an image of another origin (the library's `ord://` files) would
 * taint the canvas, and WebGL refuses to upload it.
 */
async function loadTexture(url: string | null): Promise<Texture | null> {
  if (url === null) return null;
  try {
    const response = await fetchOk(url);
    return Texture.from(await createImageBitmap(await response.blob()));
  } catch {
    return null;
  }
}

/**
 * Loads the fonts the scenes draw with: Inter, and the other shipped fonts a theme can name
 * (where one is not available on the page, Inter stands in).
 */
function loadSceneFonts(): Promise<void> {
  return loadHudFont();
}

interface PlacedElement {
  view: ElementView;
  holder: Container;
  rect: SceneRect;
  motion: SceneTemplate['elements'][number]['enter'];
}

/** The scene as PixiJS draws it; made by `createSceneView` once its images are loaded (exported for the tests). */
export class PixiSceneView implements SceneView {
  readonly display = new Container();
  private readonly card = new Container();
  private readonly placed: PlacedElement[] = [];
  private readonly textures: Texture[];
  /** Frame pixels per template pixel. */
  private frameScale = 1;

  private readonly template: SceneTemplate;

  constructor(
    { template, options }: Pick<SceneLook, 'template' | 'options'>,
    data: SceneData,
    theme: Readonly<ComponentTheme>,
    images: { avatar: Texture | null },
  ) {
    this.template = template;
    this.textures = images.avatar === null ? [] : [images.avatar];
    this.display.addChild(this.card);

    const context = { data, palette: scenePalette(theme), avatar: images.avatar };
    const shown = new Set(
      template.elements.filter((element) => elementShown(element, data, options)).map((e) => e.id),
    );
    const rects = arrangeScene(template.elements, shown);
    for (const element of template.elements) {
      const rect = rects.get(element.id);
      if (!rect) continue;
      const view = createElementView(element, rect, context);
      const holder = new Container();
      holder.addChild(view.display);
      this.card.addChild(holder);
      this.placed.push({ view, holder, rect, motion: element.enter });
    }
  }

  layout(frame: { width: number; height: number }): void {
    const scale = frame.height / FRAME.height;
    this.frameScale = scale;
    this.card.scale.set(scale);
    this.card.pivot.set(FRAME.width / 2, FRAME.height / 2);
    this.card.position.set(frame.width / 2, frame.height / 2);
    const resolution = Math.max(1, scale);
    const sharpen = (node: Container): void => {
      if (node instanceof Text) node.resolution = resolution;
      for (const child of node.children) sharpen(child as Container);
    };
    sharpen(this.card);
  }

  update(sceneTime: number, duration: number): void {
    const look = cardLook(this.template, sceneTime, duration);
    this.card.alpha = look.alpha;
    this.card.scale.set(this.frameScale * look.scale);
    const time = templateTime(sceneTime, duration, this.template.idealMs);
    for (const { view, holder, rect, motion } of this.placed) {
      const progress = motionProgress(motion, time);
      const elapsed = time - motion.delayMs;
      view.update(progress, elapsed);
      if (view.ownMotion) {
        holder.position.set(rect.x, rect.y);
        continue;
      }
      const moved = motionLook(motion.effect, progress, rect.x + rect.width / 2 > FRAME.width / 2);
      holder.alpha = moved.alpha;
      holder.visible = moved.alpha > 0;
      holder.pivot.set(rect.width / 2, rect.height / 2);
      holder.scale.set(moved.scale);
      holder.position.set(rect.x + rect.width / 2 + moved.dx, rect.y + rect.height / 2 + moved.dy);
    }
  }

  destroy(): void {
    this.display.destroy({ children: true });
    for (const texture of this.textures) texture.destroy(true);
  }
}

/**
 * Loads the images the scene needs and creates its view: its template, with the elements its
 * style's switches leave out (`options`) left out.
 */
export async function createSceneView(
  look: Pick<SceneLook, 'template' | 'options'>,
  data: SceneData,
  theme: Readonly<ComponentTheme>,
  images: { avatar: string | null },
): Promise<SceneView> {
  const [avatar, fonts] = await Promise.allSettled([loadTexture(images.avatar), loadSceneFonts()]);
  // The image never fails to load (a missing one is null); the fonts can.
  const loaded = { avatar: avatar.status === 'fulfilled' ? avatar.value : null };
  if (fonts.status === 'rejected') {
    loaded.avatar?.destroy(true);
    throw fonts.reason;
  }
  return new PixiSceneView(look, data, theme, loaded);
}
