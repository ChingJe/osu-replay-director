/**
 * What an audio clip shows besides its name: the waveform canvas (drawn by the wave layer, see
 * `wave/wave-layer.ts`), the shade of its fades, the volume line (the gain and the points of its
 * volume line, drawn in the strip from +12 dB at the top to −36 dB at the bottom), the points to
 * drag and the handles at the top corners that set the fades.
 */

import { clipDuration } from '@ord/core/edit';
import type { AudioClip } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { levelToFraction, lineDbAt, pointTimeAt, relOfPoint } from './audio-model.ts';
import type { TimeAxis } from './axis.ts';
import { WAVE_HEIGHT } from './wave/wave-layer.ts';

const SVG = 'http://www.w3.org/2000/svg';

/** A volume point selected: the clip's and its own id. */
export interface PointSelection {
  readonly clip: string;
  readonly point: string;
}

/** What the audio decoration reads of the timeline's view. */
export interface AudioViewModel {
  readonly axis: TimeAxis;
  readonly clockRate: number;
  readonly pointSel: PointSelection | null;
}

function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string>,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  return node;
}

/** The nodes of an audio clip's strip (they go inside its clip node). */
export function audioDecor(model: AudioViewModel, clip: Readonly<AudioClip>): HTMLElement[] {
  const length = clipDuration(clip, model.clockRate);
  const width = Math.max(1, model.axis.x(length));
  const height = WAVE_HEIGHT;
  const y = (db: number): number => levelToFraction(clip.gainDb + db) * height;
  // The line: its level at the start, at each point inside the clip, at the end.
  const knots: [number, number][] = [
    [0, y(lineDbAt(clip.volume, pointTimeAt(clip, 0, model.clockRate)))],
  ];
  const inside: { id: string; x: number; db: number }[] = [];
  for (const point of clip.volume) {
    const rel = relOfPoint(clip, point.at, model.clockRate);
    if (rel < 0 || rel > length) continue;
    const x = model.axis.x(rel);
    knots.push([x, y(point.db)]);
    inside.push({ id: point.id, x, db: point.db });
  }
  knots.push([width, y(lineDbAt(clip.volume, pointTimeAt(clip, length, model.clockRate)))]);
  const points = knots.map(([x, level]) => `${x.toFixed(1)},${level.toFixed(1)}`).join(' ');
  const fadeIn = model.axis.x(clip.fadeInMs);
  const fadeOut = model.axis.x(clip.fadeOutMs);

  const canvas = el('canvas', {
    class: 'tl-wave',
    attrs: {
      'data-wave-clip': clip.id,
      'data-wave-length': String(length),
      'data-wave': 'loading',
    },
  });
  const overlay = svg('svg', {
    class: 'tl-aline',
    width: String(width),
    height: String(height),
    'data-aline': clip.id,
  });
  overlay.setAttribute('preserveAspectRatio', 'none');
  if (fadeIn > 0) {
    overlay.append(svg('path', { class: 'tl-fade-shade', d: `M0,0L${fadeIn},0L0,${height}Z` }));
  }
  if (fadeOut > 0) {
    overlay.append(
      svg('path', {
        class: 'tl-fade-shade',
        d: `M${width},0L${width - fadeOut},0L${width},${height}Z`,
      }),
    );
  }
  overlay.append(
    svg('polyline', { class: 'tl-vline', points }),
    svg('polyline', { class: 'tl-vline-hit', points, 'data-vline': clip.id }),
  );
  const nodes: HTMLElement[] = [canvas, overlay as unknown as HTMLElement];
  const handle = (side: 'in' | 'out', left: number): HTMLElement => {
    const node = el('i', {
      class: `tl-fade tl-fade--${side}`,
      attrs: {
        'data-fade': side,
        'data-tip': `Fade ${side} ${((side === 'in' ? clip.fadeInMs : clip.fadeOutMs) / 1000).toFixed(2)} s`,
      },
    });
    node.style.left = `${left}px`;
    return node;
  };
  nodes.push(
    handle('in', Math.max(4.5, fadeIn)),
    handle('out', Math.min(width - 4.5, width - fadeOut)),
  );
  for (const point of inside) {
    const node = el('i', {
      class: 'tl-vpoint',
      attrs: {
        'data-point': point.id,
        'data-point-clip': clip.id,
        'aria-selected': String(
          model.pointSel?.clip === clip.id && model.pointSel.point === point.id,
        ),
        'data-tip': `${(clip.gainDb + point.db).toFixed(1)} dB`,
      },
    });
    node.style.left = `${point.x}px`;
    node.style.top = `${y(point.db)}px`;
    nodes.push(node);
  }
  return nodes;
}
