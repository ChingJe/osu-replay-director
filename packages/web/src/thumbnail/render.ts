/**
 * Draws a thumbnail: the picture of its style (`style-layer.ts`), then its layers filled in with
 * a play's data, at any scale of the 1280×720 reference canvas (the editor's canvas, a style's
 * miniature, an export at 1920×1080 or 3840×2160). The same design, data and pictures draw the
 * same picture each time.
 */

import { THUMBNAIL_FRAME, badgeState, formatTemplate } from '@ord/core';
import type {
  BadgeElement,
  BadgeState,
  PictureFrame,
  ThumbnailData,
  ThumbnailDesign,
  ThumbnailElement,
} from '@ord/core';
import { windowModIcons } from '../render/media/mod-icon-store.ts';
import type { Box, Canvas2D } from './paint.ts';
import { layoutText, measureWith, drawText, textBox } from './render-text.ts';
import { badgeBox, drawBadge, drawImage, drawMods, drawRect, modsLayout } from './render-shapes.ts';
import type { Picture } from './render-shapes.ts';
import { shownAvatar } from './shown-avatar.ts';
import { styleBitmap, styleRequest } from './style-layer.ts';

/** The pictures a thumbnail shows, decoded. */
export interface ThumbnailPictures {
  /** The beatmap's background; null when it has none (or it is not loaded). */
  readonly background: Picture | null;
  /** The player's avatar; null draws a placeholder of their initials. */
  readonly avatar: Picture | null;
  /** The files of the asset folder the design shows, by hash. */
  readonly assets: ReadonlyMap<string, Picture>;
}

/** Everything a thumbnail is drawn from. */
export interface ThumbnailScene {
  readonly design: Readonly<ThumbnailDesign>;
  readonly data: Readonly<ThumbnailData>;
  readonly pictures: ThumbnailPictures;
}

/** Fills in a template of the thumbnail with `data`. */
export function fillText(template: string, data: Readonly<ThumbnailData>): string {
  return formatTemplate(template, data.values, { purpose: 'thumbnail' }).text;
}

/**
 * Whether a badge is drawn, and when it is not why not: what the picture and the editor's hints
 * both go by (a badge whose text is blank once its tokens are filled in is not drawn).
 */
function badgeStateOf(element: Readonly<BadgeElement>, data: Readonly<ThumbnailData>): BadgeState {
  return badgeState(element.source, data, element.text, (text) => fillText(text, data));
}

/**
 * What the editor says of a layer the picture leaves out because of the data: the badge's state
 * when it is not drawn, else null. A layer the user hid is not one (hiding is their choice, not a
 * fact of the data).
 */
function undrawnBadge(
  element: Readonly<ThumbnailElement>,
  data: Readonly<ThumbnailData>,
): UndrawnState | null {
  if (element.type !== 'badge' || element.hidden) return null;
  const state = badgeStateOf(element, data);
  return state.drawn ? null : state;
}

/** What the editor says of a badge the data takes out of the picture. */
export type UndrawnState = Extract<BadgeState, { drawn: false }>;

/** The badges the picture leaves out because of the data, by layer id. */
export type UndrawnBadges = ReadonlyMap<string, UndrawnState>;

/** {@link undrawnBadge} for every layer of `design`: worked out once for each scene. */
export function undrawnBadges(
  design: Readonly<ThumbnailDesign>,
  data: Readonly<ThumbnailData>,
): UndrawnBadges {
  const undrawn = new Map<string, UndrawnState>();
  for (const element of design.layers) {
    const state = undrawnBadge(element, data);
    if (state !== null) undrawn.set(element.id, state);
  }
  return undrawn;
}

/** The scene the editor shows: what is drawn, and which of its badges the data leaves out. */
export interface EditorScene extends ThumbnailScene {
  readonly undrawn: UndrawnBadges;
}

/** What a text or badge element shows (filled in); null for the others. */
export function shownText(
  element: Readonly<ThumbnailElement>,
  data: Readonly<ThumbnailData>,
): string | null {
  if (element.type === 'text') return fillText(element.text, data);
  if (element.type === 'badge') {
    const state = badgeStateOf(element, data);
    return state.drawn ? state.text : '';
  }
  return null;
}

/** The picture a layer shows, among `pictures`, and how it is framed (null: centred, covering). */
function pictureOf(
  element: Readonly<ThumbnailElement>,
  design: Readonly<ThumbnailDesign>,
  pictures: ThumbnailPictures,
): { picture: Picture | null; frame: PictureFrame | null } {
  if (element.type !== 'image') return { picture: null, frame: null };
  if (element.source === 'avatar') return shownAvatar(design, pictures);
  return { picture: pictures.assets.get(element.source.sha256) ?? null, frame: null };
}

/**
 * Draws `scene` on `context` (a canvas of `scale` times the reference size): black, the style's
 * picture (unless it is hidden), then the layers back to front; `skip` names a layer whose text
 * is not drawn (it is being typed in place). Resolves to the boxes of the layers, reference
 * pixels, as drawn (before their rotation); hidden ones too. `wanted` says whether the result is
 * still wanted when it is the style's turn to be drawn: when it is not, nothing is drawn and the
 * result is null. With `strict` (an export) a style that cannot be drawn throws, rather than the
 * layers being drawn on black.
 */
export async function renderThumbnail(
  context: Canvas2D,
  scene: ThumbnailScene,
  scale: number,
  skip: string | null = null,
  wanted: () => boolean = () => true,
  strict = false,
): Promise<Map<string, Box> | null> {
  const width = Math.round(THUMBNAIL_FRAME.width * scale);
  const height = Math.round(THUMBNAIL_FRAME.height * scale);
  // An export draws the icons of the thumbnail's skin whatever the time they took to load; the
  // editor draws again when they are there.
  if (strict && scene.design.skinId !== undefined) {
    await windowModIcons().ready([scene.design.skinId]);
  }
  // The style's picture is made first (it may be drawn only when its turn comes); the canvas is
  // not touched until it is there, so that a canvas being redrawn is never shown blank.
  const style = await styleFor(scene, { width, height }, wanted, strict);
  // A picture from the cache comes back at once and one that is drawn comes back late: either
  // way a newer draw may have been made meanwhile, and what is on the canvas is then its.
  if (style === undefined || !wanted()) return null;
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalAlpha = 1;
  context.filter = 'none';
  context.fillStyle = '#000000';
  context.fillRect(0, 0, width, height);
  if (style !== null) context.drawImage(style, 0, 0);
  return renderLayers(context, scene, scale, skip);
}

/** The style's picture; null when there is none to draw, undefined when it is no longer wanted. */
async function styleFor(
  scene: ThumbnailScene,
  size: { width: number; height: number },
  wanted: () => boolean,
  strict: boolean,
): Promise<ImageBitmap | null | undefined> {
  const request = styleRequest(scene, size);
  if (request === null) return null;
  // A picture that could not be drawn is null; one no longer wanted is not drawn at all.
  const picture = await styleBitmap(request, wanted, strict ? 'export' : 'canvas');
  return picture ?? (wanted() ? null : undefined);
}

/**
 * Draws the layers of `scene` on `context` (a canvas of `scale` times the reference size) back to
 * front, over what is there. Returns the layers' boxes (see {@link renderThumbnail}).
 */
function renderLayers(
  context: Canvas2D,
  scene: ThumbnailScene,
  scale: number,
  skip: string | null = null,
): Map<string, Box> {
  const { design, data, pictures } = scene;
  const accent = design.theme.accent;
  const boxes = new Map<string, Box>();
  const player = data.values.player ?? '';
  for (const element of design.layers) {
    context.save();
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.shadowColor = 'transparent';
    let draw: (() => void) | null = null;
    let box: Box;
    switch (element.type) {
      case 'text': {
        const layout = layoutText(
          shownText(element, data)!,
          element.style,
          element.w,
          measureWith(context, element.style),
        );
        box = textBox(element, layout);
        if (element.id !== skip) draw = () => drawText(context, element, layout, accent, scale);
        break;
      }
      case 'badge': {
        const state = badgeStateOf(element, data);
        // A badge with nothing to say (a fact the data does not state) is not drawn; its box is
        // the one it would take, so that the editor can show and pick the place it keeps.
        const badge = badgeBox(context, element, state.drawn ? state.text : state.wouldSay);
        box = badge;
        if (state.drawn) {
          const { text } = state;
          draw = () => drawBadge(context, element, text, badge, accent, scale, element.id !== skip);
        }
        break;
      }
      case 'mods': {
        const skin = design.skinId;
        const layout = modsLayout(
          context,
          element,
          data.mods,
          skin === undefined ? null : (mod) => windowModIcons().canvasIcon(skin, mod),
        );
        box = layout.box;
        draw = () => drawMods(context, element, layout);
        break;
      }
      case 'image':
        box = element;
        {
          const { picture, frame } = pictureOf(element, design, pictures);
          draw = () => drawImage(context, element, picture, player, accent, frame);
        }
        break;
      case 'rect':
        box = element;
        draw = () => drawRect(context, element, accent);
        break;
    }
    boxes.set(element.id, { x: box.x, y: box.y, w: box.w, h: box.h });
    if (!element.hidden && draw !== null) {
      if (element.rotation !== 0) {
        const cx = box.x + box.w / 2;
        const cy = box.y + box.h / 2;
        context.translate(cx, cy);
        context.rotate((element.rotation * Math.PI) / 180);
        context.translate(-cx, -cy);
      }
      draw();
    }
    context.restore();
  }
  return boxes;
}
