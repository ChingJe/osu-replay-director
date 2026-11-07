/**
 * Draws a scene (`SceneTemplate` with its `SceneData`) with PixiJS at any instant of the scene,
 * for the player's preview and the export alike: a pure function of the scene time (no real-time
 * animation), laid out in the 1920x1080 frame and scaled to the output's height like the
 * widgets. Text and colours follow the video's component theme; images are the
 * beatmap's background (blurred and dimmed per the template) and the player's avatar (a blob URL
 * of `osuApi.avatar`). Elements whose data is missing are not drawn.
 *
 * The background fills the whole frame and stays for the whole scene; the card (everything the
 * template places) fades and grows in over `inMs` and fades out over the last `outMs`, and each
 * element appears by its own motion (see `scene-timing.ts`). A frame of another shape keeps the
 * card at the frame's height, centred.
 */

import { BlurFilter, Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import type { ComponentTheme, SceneData, SceneLook, SceneRect, SceneTemplate } from '@ord/core';
import { fetchOk } from '../fetch.ts';
import { loadHudFont } from '../render/hud/font.ts';
import { createElementView } from './scene-elements.ts';
import { arrangeScene } from './scene-layout.ts';
import { elementShown } from './scene-rules.ts';
import { parseColour, scenePalette } from './scene-style.ts';
import type { ElementView } from './scene-style.ts';
import {
  cardLook,
  motionLook,
  motionProgress,
  settledBackground,
  templateTime,
} from './scene-timing.ts';
import type { CardEdges } from './scene-timing.ts';

/**
 * How a scene is shown beyond its time: which of the card's own entrance and exit play, and how
 * far its background has settled into the play's (`settle`, 0 to 1, null when it has not; `playDim`
 * is the play's background dim, 0 to 1, which the background dims to).
 */
export interface SceneShow {
  readonly edges: CardEdges;
  readonly settle: number | null;
  readonly playDim: number;
}

/** A scene on its own: its entrance and exit play, its background is its template's. */
export const SCENE_AT_REST: SceneShow = {
  edges: { entrance: true, exit: true },
  settle: null,
  playDim: 0,
};

export interface SceneView {
  /** What the scene draws, in the frame's pixels; the caller puts it on its stage. */
  readonly display: Container;
  /** Lays the scene out for an output frame of this size. */
  layout(frame: { width: number; height: number }): void;
  /** Shows the scene at `sceneTime` (ms since its start) of a scene lasting `duration` ms. */
  update(sceneTime: number, duration: number, show?: SceneShow): void;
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
  private readonly background = new Container();
  private readonly card = new Container();
  private readonly placed: PlacedElement[] = [];
  private readonly textures: Texture[];
  private readonly backdrop: Sprite | null = null;
  private readonly blur: BlurFilter | null = null;
  /** The dimming over the background, and the level it is drawn at. */
  private readonly dim = new Graphics();
  private dimDrawn = Number.NaN;
  /** Whether the blur filter is on the background, and the strength it was last given (NaN before the first). */
  private blurred = true;
  private blurDrawn = Number.NaN;
  /** The output frame, in pixels (set by `layout`). */
  private frame: { width: number; height: number } = FRAME;
  /** Frame pixels per template pixel. */
  private frameScale = 1;

  private readonly template: SceneTemplate;

  constructor(
    { template, options }: Pick<SceneLook, 'template' | 'options'>,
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
    this.background.addChild(this.dim);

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
    this.frame = { width: frame.width, height: frame.height };
    this.frameScale = scale;
    const { background } = this.template;
    this.dimDrawn = Number.NaN;
    if (this.backdrop) this.setBackground(this.backdrop, background.blur, background.dim);
    else {
      const solid = parseColour(background.colour, 0x000000);
      this.dim.clear().rect(0, 0, frame.width, frame.height).fill(solid);
    }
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

  /**
   * Draws the beatmap background with `blur` (template pixels) and `dim` (0 to 1). The picture
   * covers the frame with room for the blur at its edges (none left when there is no blur), so
   * the edges of the picture are never in view.
   */
  private setBackground(backdrop: Sprite, blur: number, dim: number): void {
    const { width, height } = this.frame;
    if (dim !== this.dimDrawn) {
      this.dim.clear().rect(0, 0, width, height).fill({ color: 0x000000, alpha: dim });
      this.dimDrawn = dim;
    }
    const strength = blur * this.frameScale;
    const margin = strength * 2;
    const { texture } = backdrop;
    const cover = Math.max(
      (width + margin * 2) / texture.width,
      (height + margin * 2) / texture.height,
    );
    backdrop.scale.set(cover);
    backdrop.position.set(width / 2, height / 2);
    if (this.blur) {
      if (strength !== this.blurDrawn) {
        this.blur.strength = strength;
        this.blurDrawn = strength;
      }
      // A blur of nothing is no filter: the picture is drawn as it is.
      const filtered = strength > 0;
      if (filtered !== this.blurred) {
        backdrop.filters = filtered ? [this.blur] : null;
        this.blurred = filtered;
      }
    }
  }

  update(sceneTime: number, duration: number, show: SceneShow = SCENE_AT_REST): void {
    if (this.backdrop) {
      const background = settledBackground(this.template.background, show.settle, show.playDim);
      this.setBackground(this.backdrop, background.blur, background.dim);
    }
    const look = cardLook(this.template, sceneTime, duration, show.edges);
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

/**
 * Loads the images the scene needs and creates its view: its template, with the elements its
 * style's switches leave out (`options`) left out.
 */
export async function createSceneView(
  look: Pick<SceneLook, 'template' | 'options'>,
  data: SceneData,
  theme: Readonly<ComponentTheme>,
  images: { background: string | null; avatar: string | null },
): Promise<SceneView> {
  const [background, avatar, fonts] = await Promise.allSettled([
    look.template.background.kind === 'beatmap' ? loadTexture(images.background) : null,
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
  return new PixiSceneView(look, data, theme, loaded);
}
