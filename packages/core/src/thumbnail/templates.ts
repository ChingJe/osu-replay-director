/**
 * The built-in thumbnail templates (Bold, Minimal, Stats panel) and the elements a user adds,
 * with their defaults. A template is a starting layout: applying one lays out the play's
 * elements anew and keeps the elements the user added (their ids start with `user-`).
 */

import { copyData } from '../field-checks.ts';
import { THUMBNAIL_FRAME } from './design.ts';
import type {
  BackgroundElement,
  BadgeElement,
  ImageElement,
  ModsElement,
  RectElement,
  TextElement,
  ThumbnailDesign,
  ThumbnailElement,
  ThumbnailTextStyle,
} from './design.ts';

const { width: W, height: H } = THUMBNAIL_FRAME;

/** How new text looks before it is styled. */
export const DEFAULT_TEXT_STYLE: Readonly<ThumbnailTextStyle> = Object.freeze<ThumbnailTextStyle>({
  font: 'condensed',
  weight: 800,
  size: 48,
  italic: false,
  uppercase: false,
  align: 'left',
  tracking: 0,
  fit: true,
  fill: { kind: 'solid', colour: '#ffffff' },
  outline: 0,
  outlineColour: '#0b0e16',
  glow: 0,
  glowColour: 'accent',
  shadow: true,
  shadowColour: '#000000',
  shadowAlpha: 0.6,
  shadowDistance: 4,
  shadowBlur: 14,
  plate: false,
  plateColour: '#0b0e16',
  plateAlpha: 0.6,
  plateRadius: 12,
  platePadding: 14,
});

type Box = Pick<ThumbnailElement, 'id' | 'name' | 'x' | 'y' | 'w' | 'h'>;

function base(box: Box): Omit<ThumbnailElement, 'type'> {
  return { ...box, rotation: 0, hidden: false, locked: false } as Omit<ThumbnailElement, 'type'>;
}

function background(change: Partial<BackgroundElement> = {}): BackgroundElement {
  return {
    ...base({ id: 'bg', name: 'Beatmap background', x: 0, y: 0, w: W, h: H }),
    type: 'bg',
    source: 'beatmap',
    dim: 0.35,
    blur: 0,
    zoom: 1,
    vignette: true,
    ...change,
  };
}

/** A text element `text` at `x`, `y`, `w` wide (its height follows from its lines). */
export function textElement(
  id: string,
  name: string,
  [x, y, w]: readonly [number, number, number],
  content: string,
  style: Partial<ThumbnailTextStyle> = {},
): TextElement {
  const full = { ...copyData(DEFAULT_TEXT_STYLE as ThumbnailTextStyle), ...style };
  return {
    ...base({ id, name, x, y, w, h: Math.round(full.size * 1.12) }),
    type: 'text',
    text: content,
    style: full,
  };
}

export function rectElement(
  id: string,
  name: string,
  [x, y, w, h]: readonly [number, number, number, number],
  change: Partial<RectElement> = {},
): RectElement {
  return {
    ...base({ id, name, x, y, w, h }),
    type: 'rect',
    fill: { kind: 'solid', colour: '#0b0e16' },
    alpha: 1,
    radius: 0,
    outline: 0,
    outlineColour: '#ffffff',
    ...change,
  };
}

/** A badge `h` high at `x`, `y` (its width follows from its text). */
export function badgeElement(
  id: string,
  name: string,
  [x, y, h]: readonly [number, number, number],
  change: Partial<BadgeElement> = {},
): BadgeElement {
  return {
    ...base({ id, name, x, y, w: 0, h }),
    type: 'badge',
    source: 'auto',
    text: 'FC',
    byStatus: true,
    colour: 'accent',
    textColour: '#0b0e16',
    radius: 10,
    glow: 16,
    font: 'condensed',
    ...change,
  };
}

/** The mod badges, `h` high, in a box `w` wide at `x`, `y`. */
export function modsElement(
  id: string,
  name: string,
  [x, y, w, h]: readonly [number, number, number, number],
  change: Partial<ModsElement> = {},
): ModsElement {
  return {
    ...base({ id, name, x, y, w, h }),
    type: 'mods',
    style: 'filled',
    gap: 0.18,
    showNM: true,
    align: 'left',
    ...change,
  };
}

export function imageElement(
  id: string,
  name: string,
  [x, y, w, h]: readonly [number, number, number, number],
  change: Partial<ImageElement> = {},
): ImageElement {
  return {
    ...base({ id, name, x, y, w, h }),
    type: 'image',
    source: 'avatar',
    shape: 'circle',
    radius: 24,
    border: 6,
    borderColour: 'accent',
    alpha: 1,
    ...change,
  };
}

const NO_SHADOW = { shadow: false } as const;
const LABEL: Partial<ThumbnailTextStyle> = {
  weight: 600,
  size: 22,
  tracking: 5,
  fill: { kind: 'solid', colour: '#9aa1b1' },
  shadow: false,
};

function bold(): ThumbnailElement[] {
  return [
    background({ dim: 0.3 }),
    rectElement('band', 'Title band', [0, 470, W, 250], { alpha: 0.86 }),
    rectElement('stripe', 'Accent stripe', [0, 462, W, 8], {
      fill: { kind: 'solid', colour: 'accent' },
    }),
    textElement('title', 'Song title', [44, 480, 1190], '{title}', {
      weight: 900,
      size: 104,
      uppercase: true,
      shadowDistance: 6,
    }),
    textElement(
      'artist',
      'Artist & difficulty',
      [48, 596, 1100],
      '{artist}  ·  [{diff}]  ·  {stars}★',
      {
        weight: 600,
        size: 38,
        fill: { kind: 'solid', colour: '#d3d9e6' },
        ...NO_SHADOW,
      },
    ),
    modsElement('mods', 'Mods', [48, 650, 600, 46]),
    imageElement('avatar', 'Player avatar', [44, 40, 128, 128]),
    textElement('player', 'Player name', [190, 50, 560], '{player}', { font: 'rounded', size: 60 }),
    badgeElement('badge', 'Status badge', [194, 128, 46]),
    textElement('pp', 'pp', [640, 18, 600], '{pp}pp', {
      weight: 900,
      size: 180,
      align: 'right',
      fill: { kind: 'gradient', from: '#ffffff', to: 'accent', direction: 'v' },
      glow: 34,
      ...NO_SHADOW,
    }),
    textElement('acc', 'Accuracy', [740, 222, 500], '{acc}%', { size: 84, align: 'right' }),
  ];
}

function minimal(): ThumbnailElement[] {
  const round = { font: 'rounded' } as const;
  return [
    background({ dim: 0.62, blur: 8, zoom: 1.04 }),
    imageElement('avatar', 'Player avatar', [604, 70, 72, 72], { border: 3 }),
    textElement('player', 'Player name', [140, 160, 1000], '{player}', {
      ...round,
      weight: 600,
      size: 34,
      uppercase: true,
      tracking: 10,
      align: 'center',
      fill: { kind: 'solid', colour: 'accent' },
      ...NO_SHADOW,
    }),
    textElement('title', 'Song title', [60, 212, 1160], '{title}', {
      ...round,
      size: 100,
      align: 'center',
      shadowDistance: 2,
      shadowBlur: 24,
    }),
    textElement('artist', 'Artist & difficulty', [140, 342, 1000], '{artist}  ·  [{diff}]', {
      ...round,
      weight: 600,
      size: 36,
      align: 'center',
      fill: { kind: 'solid', colour: '#d8dde8' },
      ...NO_SHADOW,
    }),
    rectElement('line', 'Divider', [590, 418, 100, 4], {
      fill: { kind: 'solid', colour: 'accent' },
      radius: 2,
    }),
    textElement('stats', 'Stats line', [140, 446, 1000], '{acc}%   ·   {pp}pp   ·   {status}', {
      ...round,
      size: 50,
      align: 'center',
    }),
    modsElement('mods', 'Mods', [140, 532, 1000, 40], { style: 'outline', align: 'center' }),
    { ...badgeElement('badge', 'Status badge', [560, 600, 40]), hidden: true },
  ];
}

function statsPanel(): ThumbnailElement[] {
  const value = (
    id: string,
    name: string,
    y: number,
    content: string,
    style: Partial<ThumbnailTextStyle>,
  ): TextElement => textElement(id, name, [862, y, 380], content, { ...NO_SHADOW, ...style });
  return [
    background({ dim: 0.25, zoom: 1.08 }),
    rectElement('panel', 'Side panel', [820, 0, 460, H], { alpha: 0.9 }),
    rectElement('stripe', 'Accent stripe', [820, 0, 8, H], {
      fill: { kind: 'solid', colour: 'accent' },
    }),
    imageElement('avatar', 'Player avatar', [56, 52, 140, 140], {
      shape: 'rounded',
      radius: 28,
      border: 5,
    }),
    textElement('player', 'Player name', [220, 66, 580], '{player}', { font: 'rounded', size: 66 }),
    badgeElement('badge', 'Status badge', [224, 152, 46]),
    textElement('title', 'Song title', [52, 440, 740], '{title}', {
      weight: 900,
      size: 92,
      shadowDistance: 6,
      shadowBlur: 20,
    }),
    textElement('artist', 'Artist', [56, 548, 740], '{artist}', {
      weight: 600,
      size: 36,
      fill: { kind: 'solid', colour: '#e0e5ee' },
    }),
    textElement('diff', 'Difficulty', [56, 592, 740], '[{diff}]  ·  {stars}★', {
      size: 36,
      fill: { kind: 'solid', colour: 'accent' },
    }),
    modsElement('mods', 'Mods', [56, 648, 600, 44]),
    value('l1', 'Label: accuracy', 56, 'ACCURACY', LABEL),
    value('v1', 'Accuracy', 82, '{acc}%', { size: 84 }),
    value('l2', 'Label: performance', 210, 'PERFORMANCE', LABEL),
    value('v2', 'pp', 236, '{pp}pp', {
      weight: 900,
      size: 92,
      fill: { kind: 'solid', colour: 'accent' },
      glow: 20,
    }),
    value('l3', 'Label: combo', 370, 'COMBO', LABEL),
    value('v3', 'Combo', 396, '{combo}x', { size: 68 }),
    value('l4', 'Label: rank', 498, 'RANK ON MAP', LABEL),
    value('v4', 'Rank on map', 524, '#{rank}', { size: 68 }),
  ];
}

export interface ThumbnailTemplate {
  readonly id: string;
  readonly name: string;
  /** Its elements, new each time. */
  elements(): ThumbnailElement[];
}

/** The built-in templates, in the order the editor lists them. */
export const THUMBNAIL_TEMPLATES: readonly ThumbnailTemplate[] = Object.freeze([
  { id: 'bold', name: 'Bold', elements: bold },
  { id: 'minimal', name: 'Minimal', elements: minimal },
  { id: 'stats-panel', name: 'Stats panel', elements: statsPanel },
]);

/** The template a new project's thumbnail starts from. */
export const DEFAULT_THUMBNAIL_TEMPLATE = 'bold';

export function thumbnailTemplate(id: string): ThumbnailTemplate | null {
  return THUMBNAIL_TEMPLATES.find((template) => template.id === id) ?? null;
}

/** A new design of the template `id` (the default template's when there is none of that id). */
export function templateDesign(id: string = DEFAULT_THUMBNAIL_TEMPLATE): ThumbnailDesign {
  const template = thumbnailTemplate(id) ?? thumbnailTemplate(DEFAULT_THUMBNAIL_TEMPLATE)!;
  return { templateId: template.id, elements: template.elements(), fields: {} };
}
