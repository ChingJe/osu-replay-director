/**
 * What shows while files are dragged over the studio: the place that would take them lights up
 * (the whole window, the Media tab, the monitor or the timeline), a label next to the pointer says
 * what a drop would do, and on the timeline a line shows the time with a block on the track, on
 * the monitor a dashed box. Only draws; `FileDrops` works out what to draw.
 */

import type { LayoutRect } from '@ord/core';
import { el } from '../../dom.ts';
import type { DropSite } from '../timeline/drop-site.ts';
import { STAND_IN_MS } from './drop-preview.ts';

/** What the drag is over and what it would do. */
export type Mark =
  /** Nothing is accepted here (a dialog is open): only the label. */
  | { readonly kind: 'refused'; readonly text: string }
  | { readonly kind: 'window'; readonly text: string; readonly element: HTMLElement }
  | { readonly kind: 'media'; readonly text: string; readonly element: HTMLElement }
  | {
      readonly kind: 'timeline';
      readonly text: string;
      readonly element: HTMLElement;
      readonly site: DropSite;
      /** Only the label is wrong: the files cannot be placed (the reason is the label). */
      readonly ok: boolean;
      /** The clips go on a new track. */
      readonly newTrack: boolean;
      /** The track the block is shown on: the one the clips go on, else the one under the pointer. */
      readonly lane: HTMLElement | null;
    }
  | {
      readonly kind: 'monitor';
      readonly text: string;
      readonly element: HTMLElement;
      /** The files are all sounds: they are only imported. */
      readonly denied: boolean;
      readonly box: Readonly<LayoutRect> | null;
    };

export class DropMarks {
  private readonly tip = el('div', {
    class: 'studio-droptip',
    attrs: { 'data-studio': 'drop-tip' },
  });
  private readonly line = el('div', {
    class: 'tl-dropmark',
    attrs: { 'data-studio': 'drop-line' },
  });
  private readonly block = el('div', {
    class: 'tl-dropblock',
    attrs: { 'data-studio': 'drop-block' },
  });
  private lit: HTMLElement | null = null;
  private readonly showBox: (box: Readonly<LayoutRect> | null) => void;

  /** `showBox` draws the dashed box on the monitor's picture (reference pixels); null hides it. */
  constructor(showBox: (box: Readonly<LayoutRect> | null) => void) {
    this.showBox = showBox;
  }

  /** Draws `mark`, with its label at the pointer (`x`, `y`, viewport pixels). */
  show(mark: Mark, x: number, y: number): void {
    this.clearPlace();
    this.tip.textContent = mark.text;
    this.tip.dataset.tone =
      mark.kind === 'refused' ||
      (mark.kind === 'timeline' && !mark.ok) ||
      (mark.kind === 'monitor' && mark.denied)
        ? 'warn'
        : 'ok';
    if (!this.tip.isConnected) document.body.append(this.tip);
    const room = document.documentElement.clientWidth - this.tip.offsetWidth - 8;
    this.tip.style.left = `${Math.max(8, Math.min(x + 16, room))}px`;
    const below = y + 40 + this.tip.offsetHeight > document.documentElement.clientHeight;
    this.tip.style.top = `${below ? y - this.tip.offsetHeight - 16 : y + 24}px`;
    if (mark.kind === 'refused') return;
    this.light(mark.element, mark.kind === 'monitor' && mark.denied ? 'denied' : mark.kind);
    if (mark.kind === 'monitor') this.showBox(mark.box);
    if (mark.kind === 'timeline') this.drawTimeline(mark);
  }

  private light(element: HTMLElement, value: string): void {
    element.dataset.dropTarget = value;
    this.lit = element;
  }

  private drawTimeline(mark: Extract<Mark, { kind: 'timeline' }>): void {
    const { site, lane } = mark;
    this.line.style.left = `${site.gridX(site.at)}px`;
    site.grid.append(this.line);
    if (lane === null) return;
    this.block.dataset.new = String(mark.newTrack);
    this.block.style.left = `${site.laneX(site.at)}px`;
    this.block.style.width = `${Math.max(8, STAND_IN_MS * site.pxPerMs)}px`;
    this.block.textContent = mark.newTrack ? 'new track' : '';
    lane.append(this.block);
    lane.dataset.drop = 'true';
  }

  /** Takes what was drawn on the place away (the label stays until `clear`). */
  private clearPlace(): void {
    if (this.lit !== null) delete this.lit.dataset.dropTarget;
    this.lit = null;
    this.block.parentElement?.removeAttribute('data-drop');
    this.block.remove();
    this.line.remove();
    this.showBox(null);
  }

  /** Takes everything away. */
  clear(): void {
    this.clearPlace();
    this.tip.remove();
  }
}
