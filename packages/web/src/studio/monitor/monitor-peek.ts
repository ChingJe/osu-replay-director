/**
 * The frame the monitor shows over the picture while a clip's in or out point is dragged (see
 * `peek-target.ts`): a black cover with the frame of the file at that time and a label in its top
 * left corner, "IN-POINT clip.mkv · source 1:25:07.90". It shows the nearest key frame at once
 * and the exact frame as soon as it is decoded, and goes when the drag ends.
 */

import { el } from '../../dom.ts';
import {
  SourceFrameCancelled,
  SourceFrames,
  paintFrame,
} from '../../render/media/source-frames.ts';
import { formatClock } from '../../ui/time-format.ts';
import type { PeekTarget } from './peek-target.ts';

/** How tall the quick key frame is decoded, pixels. */
const KEY_FRAME_HEIGHT = 540;
/** How long a file stays open after the last peek, ms: dragging again does not open it again. */
const KEEP_OPEN_MS = 15_000;

export class MonitorPeek {
  readonly element: HTMLElement;
  private readonly kind: HTMLElement;
  private readonly text: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  /** Counts the shows, so that a frame that arrives for an earlier one is dropped. */
  private generation = 0;
  private opened: { sha256: string; frames: Promise<SourceFrames | string> } | null = null;
  private closing = 0;
  private current: PeekTarget | null = null;
  /** The name the label gives a file. */
  private readonly nameOf: (sha256: string) => string;

  constructor(nameOf: (sha256: string) => string) {
    this.nameOf = nameOf;
    this.kind = el('b');
    this.text = el('span');
    this.canvas = el('canvas', { attrs: { 'data-peek': 'frame' } });
    this.element = el('div', { class: 'studio-peek', attrs: { 'data-studio': 'peek' } }, [
      el('div', { class: 'studio-peek__tag' }, [this.kind, this.text]),
      this.canvas,
    ]);
    this.element.hidden = true;
  }

  /** The file `sha256` opened for its frames (once while it is peeked at). */
  private framesOf(sha256: string): Promise<SourceFrames | string> {
    window.clearTimeout(this.closing);
    if (this.opened?.sha256 !== sha256) {
      this.release();
      this.opened = { sha256, frames: SourceFrames.open(sha256) };
    }
    return this.opened.frames;
  }

  /** Closes the file that is open. */
  private release(): void {
    const opened = this.opened;
    this.opened = null;
    // A file that could not be opened has nothing to close.
    void opened?.frames
      .then((frames) => {
        if (typeof frames !== 'string') frames.close();
      })
      .catch(() => undefined);
  }

  /** Shows the frame `target` names; the same target again changes nothing. */
  show(target: PeekTarget): void {
    const same = this.current;
    if (
      same !== null &&
      same.sha256 === target.sha256 &&
      same.frame === target.frame &&
      same.kind === target.kind &&
      !this.element.hidden
    ) {
      return;
    }
    this.current = target;
    const generation = ++this.generation;
    this.kind.textContent = target.kind;
    this.text.textContent = `${this.nameOf(target.sha256)} · source ${formatClock(target.at)}`;
    this.element.hidden = false;
    void this.draw(target, generation);
  }

  private async draw(target: PeekTarget, generation: number): Promise<void> {
    const current = (): boolean => generation === this.generation;
    try {
      const frames = await this.framesOf(target.sha256);
      if (!current()) return;
      if (typeof frames === 'string') {
        this.text.textContent = `${this.nameOf(target.sha256)} · ${frames}`;
        return;
      }
      const quick = await frames.keyFrameAt(target.frame, KEY_FRAME_HEIGHT);
      if (!current()) return;
      paintFrame(this.canvas, quick);
      const exact = await frames.exactAt(target.frame);
      if (current()) paintFrame(this.canvas, exact);
    } catch (error) {
      // A frame that was no longer wanted is no failure; any other is left out: the label stays.
      if (!(error instanceof SourceFrameCancelled))
        console.warn('The peek could not be drawn.', error);
    }
  }

  /** Takes the frame away; the file is closed after a while. */
  hide(): void {
    if (this.element.hidden) return;
    this.generation++;
    this.current = null;
    this.element.hidden = true;
    window.clearTimeout(this.closing);
    this.closing = window.setTimeout(() => this.release(), KEEP_OPEN_MS);
  }

  destroy(): void {
    this.generation++;
    window.clearTimeout(this.closing);
    this.release();
    this.element.remove();
  }
}
