/**
 * Draws a scene (`SceneTemplate` with its `SceneData`) with PixiJS at any instant of the scene,
 * for the player's preview and the export alike: a pure function of the scene time (no real-time
 * animation), laid out in the 1920x1080 frame and scaled to the output's height like the
 * widgets. Text uses the widgets' fonts (Inter, and the display font for titles); images are the
 * beatmap's background (blurred and dimmed per the template) and the player's avatar (a blob URL
 * of `osuApi.avatar`). Elements whose data is missing are not drawn.
 *
 * The background fills the whole frame and stays for the whole scene; the card (everything the
 * template places) fades and grows in over `inMs` and fades out over the last `outMs`, and each
 * element appears by its own motion (see `scene-timing.ts`). A frame of another shape keeps the
 * card at the frame's height, centred.
 */

import { BlurFilter, Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import type { ComponentTheme, SceneData, SceneRect, SceneTemplate } from '@ord/core';
import { fetchOk } from '../fetch.ts';
import { loadHudFont } from '../render/hud/font.ts';
import { createElementView } from './scene-elements.ts';
import { arrangeScene } from './scene-layout.ts';
import { elementShown } from './scene-rules.ts';
import { SCENE_DISPLAY_FONT, parseColour } from './scene-style.ts';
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

/** Loads the fonts the scenes draw with; the display font is optional (Inter stands in). */
async function loadSceneFonts(): Promise<void> {
  await loadHudFont();
  try {
    await Promise.all([
      document.fonts.load(`800 40px ${SCENE_DISPLAY_FONT}`),
      document.fonts.load(`600 40px ${SCENE_DISPLAY_FONT}`),
    ]);
  } catch {
    // Not available on this page: titles use Inter.
  }
}

interface PlacedElement {
  view: ElementView;
  holder: Container;
  rect: SceneRect;
  motion: SceneTemplate['elements'][number]['enter'];
}

class PixiSceneView implements SceneView {
  readonly display = new Container();
  private readonly background = new Container();
  private readonly card = new Container();
  private readonly placed: PlacedElement[] = [];
  private readonly textures: Texture[];
  private readonly backdrop: Sprite | null = null;
  private readonly blur: BlurFilter | null = null;
  /** Frame pixels per template pixel. */
  private frameScale = 1;

  private readonly template: SceneTemplate;

  constructor(
    template: SceneTemplate,
    data: SceneData,
    theme: Readonly<ComponentTheme>,
    images: { background: Texture | null; avatar: Texture | null },
  ) {
    this.template = template;
    this.textures = [images.background, images.avatar].filter((t): t is Texture => t !== null);
    this.display.addChild(this.background, this.card);
    const { background } = template;
    if (background.kind === 'beatmap' && images.background) {
      this.backdrop = new Sprite(images.background);
      this.backdrop.anchor.set(0.5);
      if (background.blur > 0) {
        this.blur = new BlurFilter({ strength: background.blur, quality: 4 });
        this.backdrop.filters = [this.blur];
      }
      this.background.addChild(this.backdrop);
    }
    this.background.addChild(new Graphics());

    const accent = parseColour(theme.accent, 0x7cc4ff);
    const context = { data, accent, avatar: images.avatar };
    const shown = new Set(
      template.elements.filter((element) => elementShown(element, data)).map((e) => e.id),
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
    const { background } = this.template;
    const dim = this.background.children[this.background.children.length - 1] as Graphics;
    const solid = parseColour(background.colour, 0x000000);
    dim.clear().rect(0, 0, frame.width, frame.height);
    if (this.backdrop) {
      dim.fill({ color: 0x000000, alpha: background.dim });
      // Cover the frame, with room for the blur at the edges.
      const margin = background.blur * scale * 2;
      const texture = this.backdrop.texture;
      const cover = Math.max(
        (frame.width + margin * 2) / texture.width,
        (frame.height + margin * 2) / texture.height,
      );
      this.backdrop.scale.set(cover);
      this.backdrop.position.set(frame.width / 2, frame.height / 2);
      if (this.blur) this.blur.strength = background.blur * scale;
    } else dim.fill(solid);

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
    // A filter is not a child: it goes with the view, not with the sprite it was set on.
    this.blur?.destroy();
    for (const texture of this.textures) texture.destroy(true);
  }
}

/** Loads the images the scene needs and creates its view. */
export async function createSceneView(
  template: SceneTemplate,
  data: SceneData,
  theme: Readonly<ComponentTheme>,
  images: { background: string | null; avatar: string | null },
): Promise<SceneView> {
  const [background, avatar, fonts] = await Promise.allSettled([
    template.background.kind === 'beatmap' ? loadTexture(images.background) : null,
    loadTexture(images.avatar),
    loadSceneFonts(),
  ]);
  // The images never fail to load (a missing one is null); the fonts can.
  const loaded = {
    background: background.status === 'fulfilled' ? background.value : null,
    avatar: avatar.status === 'fulfilled' ? avatar.value : null,
  };
  if (fonts.status === 'rejected') {
    loaded.background?.destroy(true);
    loaded.avatar?.destroy(true);
    throw fonts.reason;
  }
  return new PixiSceneView(template, data, theme, loaded);
}
