/**
 * Draws a thumbnail: its design filled in with a play's data, at any scale of the 1280×720
 * reference canvas (the editor's canvas, a template's miniature, an export at 1920×1080 or
 * 3840×2160). The same design, data and pictures draw the same picture each time.
 */

import { THUMBNAIL_FRAME, badgeText, formatTemplate } from '@ord/core';
import type { ThumbnailData, ThumbnailDesign, ThumbnailElement } from '@ord/core';
import type { Box, Canvas2D } from './paint.ts';
import { layoutText, measureWith, drawText, textBox } from './render-text.ts';
import {
  badgeBox,
  drawBackground,
  drawBadge,
  drawImage,
  drawMods,
  drawRect,
  modsLayout,
} from './render-shapes.ts';
import type { Picture } from './render-shapes.ts';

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
  /** The accent of the video's component theme. */
  readonly accent: string;
  readonly pictures: ThumbnailPictures;
}

/** Fills in a template of the thumbnail with `data`. */
export function fillText(template: string, data: Readonly<ThumbnailData>): string {
  return formatTemplate(template, data.values, { purpose: 'thumbnail' }).text;
}

/** What a text or badge element shows (filled in); null for the others. */
export function shownText(
  element: Readonly<ThumbnailElement>,
  data: Readonly<ThumbnailData>,
): string | null {
  if (element.type === 'text') return fillText(element.text, data);
  if (element.type === 'badge') {
    return fillText(badgeText(element.source, data, element.text), data);
  }
  return null;
}

/** The picture an element shows, among `pictures`. */
function pictureOf(element: Readonly<ThumbnailElement>, pictures: ThumbnailPictures) {
  if (element.type === 'bg') {
    return element.source === 'beatmap'
      ? pictures.background
      : (pictures.assets.get(element.source.sha256) ?? null);
  }
  if (element.type === 'image') {
    return element.source === 'avatar'
      ? pictures.avatar
      : (pictures.assets.get(element.source.sha256) ?? null);
  }
  return null;
}

/**
 * Draws `scene` on `context` (a canvas of `scale` times the reference size), back to front;
 * `skip` names an element whose text is not drawn (it is being typed in place). The boxes of the
 * elements, reference pixels, as drawn (before their rotation); hidden ones too.
 */
export function renderThumbnail(
  context: Canvas2D,
  scene: ThumbnailScene,
  scale: number,
  skip: string | null = null,
): Map<string, Box> {
  const { design, data, accent, pictures } = scene;
  const width = Math.round(THUMBNAIL_FRAME.width * scale);
  const height = Math.round(THUMBNAIL_FRAME.height * scale);
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalAlpha = 1;
  context.filter = 'none';
  context.fillStyle = '#000000';
  context.fillRect(0, 0, width, height);
  const boxes = new Map<string, Box>();
  const player = data.values.player ?? '';
  for (const element of design.elements) {
    context.save();
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.shadowColor = 'transparent';
    let draw: (() => void) | null = null;
    let box: Box;
    switch (element.type) {
      case 'bg':
        box = { x: 0, y: 0, w: THUMBNAIL_FRAME.width, h: THUMBNAIL_FRAME.height };
        draw = () =>
          drawBackground(context, element, pictureOf(element, pictures), { width, height, scale });
        break;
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
        const text = shownText(element, data)!;
        const badge = badgeBox(context, element, text);
        box = badge;
        draw = () => drawBadge(context, element, text, badge, accent, scale, element.id !== skip);
        break;
      }
      case 'mods': {
        const layout = modsLayout(context, element, data.mods);
        box = layout.box;
        draw = () => drawMods(context, element, layout);
        break;
      }
      case 'image':
        box = element;
        draw = () => drawImage(context, element, pictureOf(element, pictures), player, accent);
        break;
      case 'rect':
        box = element;
        draw = () => drawRect(context, element, accent);
        break;
    }
    boxes.set(element.id, { x: box.x, y: box.y, w: box.w, h: box.h });
    if (!element.hidden && draw !== null) {
      if (element.rotation !== 0 && element.type !== 'bg') {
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
