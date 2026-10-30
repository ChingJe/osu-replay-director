/**
 * The thumbnail's elements other than text: the background (a picture filling the canvas, dimmed,
 * blurred, zoomed into, with a vignette), rectangles, the status badge, the mod badges and
 * pictures (the player's avatar or a picture of the asset folder, in a circle, a rounded or a
 * square frame). Each drawing function returns the box the element takes, reference pixels.
 */

import { statusKind } from '@ord/core';
import type {
  BackgroundElement,
  BadgeElement,
  ImageElement,
  ModsElement,
  RectElement,
  StatusKind,
  ThumbnailColour,
} from '@ord/core';
import { thumbnailFont } from './fonts.ts';
import { colourOf, fillPaint, roundedBox } from './paint.ts';
import type { Box, Canvas2D } from './paint.ts';

/** A decoded picture to draw. */
export type Picture = ImageBitmap | HTMLCanvasElement | OffscreenCanvas;

/** Draws `picture` covering `box` (cropped to its proportions, centred), `zoom` times larger. */
function cover(context: Canvas2D, picture: Picture, box: Box, zoom = 1): void {
  const scale = Math.max(box.w / picture.width, box.h / picture.height) * zoom;
  const w = picture.width * scale;
  const h = picture.height * scale;
  context.drawImage(picture, box.x + (box.w - w) / 2, box.y + (box.h - h) / 2, w, h);
}

/**
 * Draws the background over the whole canvas of `width` × `height` device pixels (`scale` per
 * reference pixel): `picture`, or a plain dark gradient without one.
 */
export function drawBackground(
  context: Canvas2D,
  element: Readonly<BackgroundElement>,
  picture: Picture | null,
  size: { width: number; height: number; scale: number },
): void {
  const { width, height, scale } = size;
  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  const canvas = { x: 0, y: 0, w: width, h: height };
  if (picture === null) {
    const gradient = context.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, '#1d2333');
    gradient.addColorStop(1, '#0b0e16');
    context.fillStyle = gradient;
    context.fillRect(0, 0, width, height);
  } else {
    // A blurred edge fades to transparent: zooming in a little keeps it off the canvas.
    const zoom = element.zoom * (element.blur > 0 ? 1 + element.blur * 0.012 : 1);
    context.filter = element.blur > 0 ? `blur(${element.blur * scale}px)` : 'none';
    cover(context, picture, canvas, zoom);
    context.filter = 'none';
  }
  context.fillStyle = `rgba(0,0,0,${element.dim})`;
  context.fillRect(0, 0, width, height);
  if (element.vignette) {
    const gradient = context.createRadialGradient(
      width / 2,
      height / 2,
      height * 0.35,
      width / 2,
      height / 2,
      width * 0.65,
    );
    gradient.addColorStop(0, 'rgba(0,0,0,0)');
    gradient.addColorStop(1, 'rgba(0,0,0,0.55)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, width, height);
  }
  context.restore();
}

export function drawRect(context: Canvas2D, element: Readonly<RectElement>, accent: string): void {
  context.globalAlpha = element.alpha;
  context.fillStyle = fillPaint(context, element.fill, element, accent);
  roundedBox(context, element, element.radius);
  context.fill();
  if (element.outline > 0) {
    context.strokeStyle = colourOf(element.outlineColour, accent);
    context.lineWidth = element.outline;
    context.stroke();
  }
  context.globalAlpha = 1;
}

/** The colours of a badge by the status it says: its fill from and to, and its text. */
const STATUS_COLOURS: Readonly<Record<StatusKind, readonly ThumbnailColour[]>> = {
  first: ['#ffd76a', '#ffad33', '#3a2400'],
  topPlay: ['accent', 'accent', '#08131d'],
  fc: ['#6be39a', '#3fbf74', '#062413'],
  miss: ['#ff6b7a', '#e0485a', '#ffffff'],
};

/** The colours a badge saying `text` is drawn in: by its status, or its own. */
export function badgeColours(
  element: Readonly<BadgeElement>,
  text: string,
): readonly ThumbnailColour[] {
  const kind = element.byStatus ? statusKind(text) : null;
  return kind === null
    ? [element.colour, element.colour, element.textColour]
    : STATUS_COLOURS[kind];
}

function badgeFont(element: Readonly<BadgeElement>): string {
  return thumbnailFont(element.font, 900, element.h * 0.52);
}

/** The box a badge saying `text` takes: as high as its element, as wide as its text. */
export function badgeBox(context: Canvas2D, element: Readonly<BadgeElement>, text: string): Box {
  context.font = badgeFont(element);
  context.letterSpacing = `${element.h * 0.02}px`;
  const w = context.measureText(text).width + element.h * 0.9;
  return { x: element.x, y: element.y, w, h: element.h };
}

export function drawBadge(
  context: Canvas2D,
  element: Readonly<BadgeElement>,
  text: string,
  box: Box,
  accent: string,
  scale: number,
  withText: boolean,
): void {
  const [from, to, ink] = badgeColours(element, text).map((colour) => colourOf(colour, accent));
  const gradient = context.createLinearGradient(box.x, box.y, box.x + box.w, box.y + box.h);
  gradient.addColorStop(0, from!);
  gradient.addColorStop(1, to!);
  if (element.glow > 0) {
    context.shadowColor = from!;
    context.shadowBlur = element.glow * scale;
  }
  context.fillStyle = gradient;
  roundedBox(context, box, element.radius);
  context.fill();
  context.shadowColor = 'transparent';
  if (!withText) return;
  context.font = badgeFont(element);
  context.letterSpacing = `${element.h * 0.02}px`;
  context.fillStyle = ink!;
  context.textBaseline = 'middle';
  context.textAlign = 'center';
  context.fillText(text, box.x + box.w / 2, box.y + box.h / 2 + box.h * 0.03);
  context.textAlign = 'left';
}

/** The colours of the mod badges by kind: easier, HD, HR, faster, automation. */
const MOD_COLOURS: Readonly<Record<string, string>> = {
  HD: '#ffd36e',
  FL: '#b9c0cc',
  HR: '#ff8a7a',
  DT: '#c79bff',
  NC: '#c79bff',
  EZ: '#8fe3a5',
  NF: '#8fe3a5',
  HT: '#8fe3a5',
  SO: '#8ccfff',
  RX: '#8ccfff',
  AP: '#8ccfff',
  NM: '#5b6374',
};

/** The mod badges of an element: each one's text, place and width. */
export interface ModsLayout {
  readonly badges: readonly { readonly mod: string; readonly x: number; readonly w: number }[];
  readonly box: Box;
}

export function modsLayout(
  context: Canvas2D,
  element: Readonly<ModsElement>,
  mods: readonly string[],
): ModsLayout {
  const list = mods.length > 0 ? mods : element.showNM ? ['NM'] : [];
  const { h } = element;
  context.font = thumbnailFont('condensed', 800, h * 0.5);
  context.letterSpacing = '0px';
  const widths = list.map((mod) => context.measureText(mod).width + h * 0.7);
  const gap = h * element.gap;
  const total = widths.reduce((sum, w) => sum + w, 0) + Math.max(0, list.length - 1) * gap;
  const free = element.w - total;
  let x =
    element.x + (element.align === 'center' ? free / 2 : element.align === 'right' ? free : 0);
  const box = { x, y: element.y, w: Math.max(total, h), h };
  const badges = list.map((mod, index) => {
    const badge = { mod, x, w: widths[index]! };
    x += badge.w + gap;
    return badge;
  });
  return { badges, box: list.length === 0 ? { ...box, w: h } : box };
}

export function drawMods(
  context: Canvas2D,
  element: Readonly<ModsElement>,
  layout: ModsLayout,
): void {
  const { h, y } = element;
  context.font = thumbnailFont('condensed', 800, h * 0.5);
  context.letterSpacing = '0px';
  context.textBaseline = 'middle';
  context.textAlign = 'center';
  for (const { mod, x, w } of layout.badges) {
    const colour = MOD_COLOURS[mod] ?? '#9aa1b1';
    roundedBox(context, { x, y, w, h }, h * 0.28);
    if (element.style === 'filled') {
      context.fillStyle = colour;
      context.fill();
      context.fillStyle = mod === 'NM' ? '#e8eaf0' : '#10131a';
    } else {
      context.fillStyle = 'rgba(10,12,18,0.55)';
      context.fill();
      context.strokeStyle = colour;
      context.lineWidth = Math.max(2, h * 0.07);
      context.stroke();
      context.fillStyle = colour;
    }
    context.fillText(mod, x + w / 2, y + h / 2 + h * 0.03);
  }
  context.textAlign = 'left';
}

function framePath(context: Canvas2D, element: Readonly<ImageElement>): void {
  if (element.shape === 'circle') {
    context.beginPath();
    context.ellipse(
      element.x + element.w / 2,
      element.y + element.h / 2,
      element.w / 2,
      element.h / 2,
      0,
      0,
      Math.PI * 2,
    );
  } else {
    roundedBox(context, element, element.shape === 'rounded' ? element.radius : 0);
  }
}

/** A hue of `text`, the same each time. */
function hueOf(text: string): number {
  let hash = 0;
  for (const character of text) hash = (hash * 31 + character.codePointAt(0)!) % 360;
  return hash;
}

/**
 * The avatar drawn without the player's picture: a gradient of a hue of their name, a figure
 * and their initials.
 */
function placeholderAvatar(context: Canvas2D, element: Readonly<ImageElement>, name: string): void {
  const { x, y, w, h } = element;
  const hue = hueOf(name);
  const gradient = context.createLinearGradient(x, y, x + w, y + h);
  gradient.addColorStop(0, `hsl(${hue},70%,62%)`);
  gradient.addColorStop(1, `hsl(${(hue + 70) % 360},60%,38%)`);
  context.fillStyle = gradient;
  context.fillRect(x, y, w, h);
  context.fillStyle = 'rgba(255,255,255,0.16)';
  context.beginPath();
  context.arc(x + w * 0.5, y + h * 1.05, w * 0.42, 0, Math.PI * 2);
  context.fill();
  const initials = (name.match(/[\p{L}\p{N}]/gu) ?? ['?']).slice(0, 2).join('').toUpperCase();
  context.fillStyle = '#ffffff';
  context.font = thumbnailFont('rounded', 800, Math.min(w, h) * 0.34);
  context.letterSpacing = '0px';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(initials, x + w / 2, y + h * 0.46);
  context.textAlign = 'left';
}

/**
 * Draws a picture element: `picture` (the avatar or the file it names), or for an avatar
 * without one the placeholder of `name`, or a grey box for a file that is not there.
 */
export function drawImage(
  context: Canvas2D,
  element: Readonly<ImageElement>,
  picture: Picture | null,
  name: string,
  accent: string,
): void {
  context.globalAlpha = element.alpha;
  context.save();
  framePath(context, element);
  context.clip();
  if (picture !== null) cover(context, picture, element);
  else if (element.source === 'avatar') placeholderAvatar(context, element, name);
  else {
    context.fillStyle = '#333a48';
    context.fillRect(element.x, element.y, element.w, element.h);
  }
  context.restore();
  if (element.border > 0) {
    framePath(context, element);
    context.strokeStyle = colourOf(element.borderColour, accent);
    context.lineWidth = element.border;
    context.stroke();
  }
  context.globalAlpha = 1;
}
