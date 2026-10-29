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

/** A thumbnail of the style `styleId` of `type`. */
export function styleThumb(type: ElementType, styleId: string): HTMLElement {
  return el('div', { class: 'studio-thumb', attrs: { 'data-look': lookOf(styleId) } }, [
    el('span', { text: SAMPLES[type] }),
  ]);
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
