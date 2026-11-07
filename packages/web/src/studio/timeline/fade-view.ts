/**
 * The fades of a clip as the timeline draws them, the same for a picture and a sound: the
 * darkened triangles at the two ends with the slanted line of each ramp, and the small square
 * handles at the top corners that set them. The handle's drag is in `fade-drag.ts`.
 */

import type { AudioClip, VideoClip } from '@ord/core/edit';
import { el } from '../../dom.ts';
import type { TimeAxis } from './axis.ts';

const SVG = 'http://www.w3.org/2000/svg';

/** An SVG element with its attributes. */
export function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string>,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  return node;
}

/**
 * The shade and ramp lines of the fades, as SVG children for a box `width` wide and `height`
 * high (the fade lengths are in the same unit as `width`). Nothing for a fade of 0.
 */
export function fadeShapes(
  width: number,
  height: number,
  fadeIn: number,
  fadeOut: number,
): SVGElement[] {
  const shapes: SVGElement[] = [];
  if (fadeIn > 0) {
    shapes.push(
      svg('path', { class: 'tl-fade-shade', d: `M0,0L${fadeIn},0L0,${height}Z` }),
      svg('line', {
        class: 'tl-fade-ramp',
        x1: '0',
        y1: String(height),
        x2: String(fadeIn),
        y2: '0',
      }),
    );
  }
  if (fadeOut > 0) {
    shapes.push(
      svg('path', {
        class: 'tl-fade-shade',
        d: `M${width},0L${width - fadeOut},0L${width},${height}Z`,
      }),
      svg('line', {
        class: 'tl-fade-ramp',
        x1: String(width - fadeOut),
        y1: '0',
        x2: String(width),
        y2: String(height),
      }),
    );
  }
  return shapes;
}

/** The fade handles of `clip`, `width` px wide: the left one for the fade in, the right for the fade out. */
export function fadeHandles(
  clip: Readonly<AudioClip | VideoClip>,
  width: number,
  axis: TimeAxis,
): HTMLElement[] {
  return [fadeHandle(clip, 'in', width, axis), fadeHandle(clip, 'out', width, axis)];
}

function fadeHandle(
  clip: Readonly<AudioClip | VideoClip>,
  side: 'in' | 'out',
  width: number,
  axis: TimeAxis,
): HTMLElement {
  const ms = side === 'in' ? clip.fadeInMs : clip.fadeOutMs;
  const node = el('i', {
    class: `tl-fade tl-fade--${side}`,
    attrs: {
      'data-fade': side,
      'data-tip': `Fade ${side} ${(ms / 1000).toFixed(2)} s (drag; double-click to remove)`,
    },
  });
  const length = axis.x(ms);
  node.style.left = `${side === 'in' ? Math.max(4.5, length) : Math.min(width - 4.5, width - length)}px`;
  return node;
}

/**
 * What a picture clip shows of its fades: the shade with the ramp lines over its whole box and
 * the handles at its top corners (`length` is its length in video ms).
 */
export function pictureFadeDecor(
  clip: Readonly<VideoClip>,
  length: number,
  axis: TimeAxis,
): HTMLElement[] {
  const width = Math.max(1, axis.x(length));
  const overlay = svg('svg', {
    class: 'tl-vfade',
    width: String(width),
    height: '100%',
    viewBox: `0 0 ${width} 100`,
    preserveAspectRatio: 'none',
    'data-vfade': clip.id,
  });
  overlay.append(...fadeShapes(width, 100, axis.x(clip.fadeInMs), axis.x(clip.fadeOutMs)));
  return [overlay as unknown as HTMLElement, ...fadeHandles(clip, width, axis)];
}
