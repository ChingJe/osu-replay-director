/**
 * Small static previews for the studio's pickers: a style (a sample of what an element of its
 * type shows, in the style's look: the skin's digits, or the application's plate), an element
 * type, and a whole layout (each element's box in a miniature frame). They are drawings of the
 * idea, not renders: drawing each style live for every thumbnail would cost a renderer each.
 */

import { REFERENCE_FRAME } from '@ord/core';
import type { ElementType, LayoutRect, VideoLayout } from '@ord/core';
import { el } from '../dom.ts';

/** What an element of each type shows, in a few characters. */
const SAMPLES: Readonly<Record<ElementType, string>> = {
  playfield: '○ ○',
  score: '00412830',
  accuracy: '98.42%',
  combo: '1287x',
  pp: '612pp',
  stars: '6.12★',
  bpm: '180 BPM',
  keys: 'K1 K2',
  hitError: '┃┃·┃',
  judgements: '300 100 X',
  health: '▬▬▬▬▬',
  progress: '1:12',
  strainGraph: '▁▃▆▇▅▂',
  leaderboard: '#1 #2 #3',
  playerInfo: 'Player',
  mapInfo: 'Map info',
  skip: 'Skip ›',
  countdown: '3',
  text: 'Text',
  image: 'Image',
  video: 'Video',
  logo: 'Logo',
};

/** The look a style's thumbnail takes, by the style's name part (`skin`, `classic`…). */
function lookOf(styleId: string): string {
  return styleId.slice(styleId.indexOf('.') + 1);
}

/** A part of a drawn sample: an element of `class` (`studio-thumb__<class>`) with `text`. */
function part(name: string, text = '', children: HTMLElement[] = []): HTMLElement {
  return el('i', { class: `studio-thumb__${name}`, text }, children);
}

/** A bar of a sample at `left` % of its row, `width` % wide. */
function bar(left: number, width: number): HTMLElement {
  const made = part('bar');
  made.style.left = `${left}%`;
  made.style.width = `${width}%`;
  return made;
}

/**
 * Drawings of the overlay styles, which a few characters do not show: what their element looks
 * like in miniature (plates, lanes, rows, a curve), by style id.
 */
const DRAWN_SAMPLES: Readonly<Record<string, () => HTMLElement[]>> = {
  'builtin:score.small': () => [part('num', '6,412,830')],
  'builtin:accuracy.small': () => [part('label', 'ACC'), part('num', '98.42%')],
  'builtin:combo.small': () => [part('num', '412x'), part('label', 'COMBO')],
  'builtin:combo.box': () => [part('label', 'COMBO'), part('num', '412'), part('rest', '/1402x')],
  'builtin:pp.box': () => [part('label', 'PP'), part('num', '612'), part('rest', '/655')],
  'builtin:pp.plain': () => [part('num', '612'), part('label', 'PP')],
  'builtin:pp.fc': () => [part('num', '612'), part('rest', 'if FC 655')],
  'builtin:hitError.ur': () => [part('num', '84.20'), part('scale')],
  'builtin:keys.trail': () => [
    part('lane', '', [bar(8, 10), bar(30, 22), bar(70, 8), bar(86, 12)]),
    part('lane', '', [bar(16, 6), bar(44, 30), bar(82, 6)]),
  ],
  'builtin:leaderboard.compact': () => [part('row'), part('row live'), part('row')],
  'builtin:leaderboard.avatar': () => [
    part('row', '', [part('pic')]),
    part('row live', '', [part('pic')]),
    part('row', '', [part('pic')]),
  ],
  'builtin:leaderboard.card': () => [part('card'), part('card live'), part('card')],
  'builtin:strainGraph.area': () => [part('area'), part('cut')],
  'builtin:mapInfo.broadcast': () => [part('band'), part('pic')],
};

/** A thumbnail of the style `styleId` of `type`. */
export function styleThumb(type: ElementType, styleId: string): HTMLElement {
  const drawn = DRAWN_SAMPLES[styleId];
  return el(
    'div',
    { class: 'studio-thumb', attrs: { 'data-look': lookOf(styleId) } },
    drawn === undefined ? [el('span', { text: SAMPLES[type] })] : drawn(),
  );
}

/**
 * Where the skin's elements, which place themselves, roughly are in the reference frame: only
 * for the layout thumbnails.
 */
const SKIN_PLACES: Readonly<Record<string, LayoutRect>> = {
  skinScore: { x: 1580, y: 0, width: 340, height: 64 },
  skinAccuracy: { x: 1760, y: 66, width: 160, height: 34 },
  skinProgress: { x: 1700, y: 68, width: 30, height: 30 },
  skinHealth: { x: 0, y: 0, width: 880, height: 40 },
  skinCombo: { x: 0, y: 1000, width: 260, height: 80 },
  skinKeys: { x: 1850, y: 400, width: 70, height: 300 },
  skip: { x: 1690, y: 970, width: 230, height: 110 },
};

const PLAYFIELD: LayoutRect = { x: 384, y: 126, width: 1152, height: 864 };

/** A miniature of `layout`'s gameplay: the playfield's box and each visible element's. */
export function layoutThumb(layout: Readonly<VideoLayout>): HTMLElement {
  const frame = el('div', { class: 'studio-mini', attrs: { 'aria-hidden': 'true' } });
  for (const element of layout.elements) {
    if (!element.visible || !element.scenes.includes('gameplay')) continue;
    const rect =
      element.rect ?? (element.type === 'playfield' ? PLAYFIELD : SKIN_PLACES[element.id]);
    if (rect === undefined) continue;
    const box = el('i', {
      class: element.type === 'playfield' ? 'studio-mini__playfield' : 'studio-mini__element',
    });
    box.style.left = `${(rect.x / REFERENCE_FRAME.width) * 100}%`;
    box.style.top = `${(rect.y / REFERENCE_FRAME.height) * 100}%`;
    box.style.width = `${(rect.width / REFERENCE_FRAME.width) * 100}%`;
    box.style.height = `${(rect.height / REFERENCE_FRAME.height) * 100}%`;
    if (element.rotation !== 0) box.style.transform = `rotate(${element.rotation}deg)`;
    frame.append(box);
  }
  return frame;
}

/** A part of a scene thumbnail: its kind and box, in percent of the miniature frame. */
type ScenePart = readonly [
  kind: string,
  x: number,
  y: number,
  width: number,
  height: number,
  text?: string,
];

/**
 * A miniature of a scene style: its cards' look (the round glass card of the classic styles, the
 * flat one of the compact styles) and where it puts its card, its picture, its text and its
 * figures, in a 16:9 frame (a drawing of the layout, not a render).
 */
interface SceneThumb {
  readonly look: 'glass' | 'flat';
  readonly parts: readonly ScenePart[];
}

/** The miniatures of the scene styles, by style id. */
const SCENE_THUMBS: Readonly<Record<string, SceneThumb>> = {
  'builtin:playerCard.centred': {
    look: 'glass',
    parts: [
      ['card', 11, 18, 78, 63],
      ['dot', 18, 24, 14, 24],
      ['line', 15, 52, 22, 6],
      ['line', 42, 24, 18, 10],
      ['line', 64, 24, 18, 10],
      ['tile', 42, 40, 40, 9],
      ['area', 42, 54, 40, 22],
    ],
  },
  'builtin:playerCard.left': {
    look: 'glass',
    parts: [
      ['card', 6, 18, 64, 63],
      ['dot', 10, 24, 14, 24],
      ['line', 10, 52, 20, 6],
      ['line', 34, 24, 15, 10],
      ['line', 52, 24, 14, 10],
      ['tile', 34, 40, 32, 9],
      ['area', 34, 54, 32, 22],
    ],
  },
  'builtin:playerCard.compact': {
    look: 'flat',
    parts: [
      ['card', 19, 30, 62, 40],
      ['dot', 22, 35, 11, 19],
      ['line', 36, 36, 30, 7],
      ['tile', 36, 52, 42, 10],
    ],
  },
  'builtin:beatmapCard.centred': {
    look: 'glass',
    parts: [
      ['card', 11, 18, 78, 63],
      ['line', 15, 24, 50, 9],
      ['line', 15, 36, 30, 5],
      ['tile', 15, 56, 38, 9],
      ['tile', 15, 68, 38, 9],
      ['bars', 60, 40, 25, 36],
    ],
  },
  'builtin:beatmapCard.left': {
    look: 'glass',
    parts: [
      ['card', 6, 18, 60, 63],
      ['line', 10, 24, 42, 9],
      ['line', 10, 36, 26, 5],
      ['tile', 10, 56, 30, 9],
      ['tile', 10, 68, 30, 9],
      ['bars', 44, 40, 18, 36],
    ],
  },
  'builtin:beatmapCard.compact': {
    look: 'flat',
    parts: [
      ['card', 19, 22, 62, 56],
      ['line', 22, 27, 40, 8],
      ['line', 22, 38, 24, 4],
      ['tile', 22, 48, 56, 8],
      ['tile', 22, 58, 56, 8],
      ['tile', 22, 68, 56, 6],
    ],
  },
  'builtin:results.classic': {
    look: 'glass',
    parts: [
      ['card', 4, 4, 92, 10],
      ['card', 4, 16, 37, 74],
      ['text', 7, 20, 12, 18, 'S'],
      ['line', 7, 44, 30, 8],
      ['tile', 7, 58, 30, 9],
      ['card', 43, 16, 53, 48],
      ['row', 45, 22, 49, 5],
      ['row', 45, 30, 49, 5],
      ['row', 45, 38, 49, 5],
      ['card', 43, 66, 26, 24],
      ['card', 70, 66, 26, 24],
    ],
  },
  'builtin:results.showcase': {
    look: 'flat',
    parts: [
      ['band', 0, 0, 100, 9],
      ['card', 3, 14, 20, 23],
      ['card', 3, 39, 20, 18],
      ['ring', 36, 18, 28, 50, 'S'],
      ['line', 70, 22, 22, 7],
      ['line', 70, 34, 16, 6],
      ['line', 70, 45, 16, 6],
      ['tile', 70, 58, 26, 9],
    ],
  },
  'builtin:failCard.failed': {
    look: 'glass',
    parts: [
      ['card', 27, 19, 46, 61],
      ['fail', 31, 25, 38, 13, 'FAILED'],
      ['line', 33, 42, 34, 5],
      ['line', 33, 56, 34, 3],
      ['tile', 33, 63, 34, 9],
    ],
  },
  'builtin:failCard.partial': {
    look: 'glass',
    parts: [
      ['fail', 10, 32, 38, 18, 'FAILED'],
      ['card', 64, 0, 36, 100],
      ['line', 67, 22, 26, 6],
      ['line', 67, 54, 26, 3],
      ['tile', 67, 60, 26, 18],
    ],
  },
  'builtin:failCard.compact': {
    look: 'flat',
    parts: [
      ['card', 29, 23, 42, 54],
      ['fail', 33, 27, 34, 11, 'FAILED'],
      ['line', 33, 42, 34, 4],
      ['line', 33, 52, 34, 2],
      ['tile', 33, 58, 34, 7],
      ['tile', 33, 67, 34, 6],
    ],
  },
};

/** A thumbnail of the scene style `styleId`: a miniature of where it places its parts. */
export function sceneStyleThumb(styleId: string): HTMLElement {
  const thumb = SCENE_THUMBS[styleId];
  const frame = el('div', {
    class: 'studio-scene-thumb',
    attrs: { 'aria-hidden': 'true', 'data-look': thumb?.look ?? 'glass' },
  });
  for (const [kind, x, y, width, height, text] of thumb?.parts ?? []) {
    const node = el('i', { class: `studio-scene-thumb__${kind}`, text: text ?? '' });
    node.style.left = `${x}%`;
    node.style.top = `${y}%`;
    node.style.width = `${width}%`;
    node.style.height = `${height}%`;
    frame.append(node);
  }
  return frame;
}
