/** The badge a clip shows next to its name when it plays its file at a speed other than 100 %. */

import type { AudioClip, VideoClip } from '@ord/core/edit';
import { el } from '../../dom.ts';

/** `150%`, `33.33%`: a speed as the badge and the Speed field write it. */
export function formatPercent(speed: number): string {
  return `${+(speed * 100).toFixed(2)}%`;
}

/** The badge of `clip`; null when it plays at its own speed or has none. */
export function speedBadge(clip: Readonly<VideoClip | AudioClip>): HTMLElement | null {
  const speed = clip.kind === 'element' ? clip.media.speed : clip.kind === 'media' ? clip.speed : 1;
  if (Math.abs(speed - 1) < 1e-9) return null;
  return el('span', {
    class: 'tl-clip__speed',
    text: formatPercent(speed),
    attrs: { 'data-speed': String(speed) },
  });
}
