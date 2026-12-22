/**
 * A vertical fader: a track with marks, a cap that follows the pointer, a bar behind the cap that
 * shows the spread of several values when they differ ("mixed", the cap hollow). A press moves the
 * cap to the pointer (or, when it lands on the cap, keeps the offset), a drag follows it, a
 * double-click puts it back to 0 dB, the wheel nudges it. What the fader edits is the caller's
 * (`FaderConfig`): the fader reports levels and the gesture's start and end.
 */

import { el } from '../../dom.ts';
import { holdHalfDone } from '../../project/half-done.ts';
import {
  TRACK_SCALE,
  dbToPlace,
  faderKeyStep,
  formatDb,
  nudgeOf,
  placeToDb,
} from './mixer-model.ts';
import type { FaderScale, Spread } from './mixer-model.ts';

/** The space above and below the track where the cap's centre can still go, px. */
const PAD = 6;

/** How a drag reached a level: `alt` the Alt key was down at the press, `base` the value then. */
export interface Gesture {
  readonly alt: boolean;
  readonly base: number;
}

export interface FaderConfig {
  /** `data-fader` for the tests. */
  readonly name: string;
  readonly label: string;
  /** A narrow fader with no numbers (the stem faders). */
  readonly mini?: boolean;
  /** The range and law of the fader; the track scale (-60 to +12 dB) when not given. */
  readonly scale?: FaderScale;
  /** The value(s) the fader shows now. */
  value(): Spread;
  /** A disabled fader shows its value and does not move. */
  disabled?(): boolean;
  /** A gesture starts (a press, the wheel). */
  begin?(): void;
  /** The cap is at `db` (tenths of a dB; whole dB with Shift). Called on every move of a gesture. */
  live(db: number, gesture: Gesture): void;
  /** The gesture ended: make it one step. */
  end(): void;
  /** Takes back what `live` showed. */
  cancel(): void;
  /** Double-click: back to 0 dB, as one step. */
  reset(): void;
}

export class Fader {
  readonly element: HTMLElement;
  private readonly config: FaderConfig;
  private readonly cap: HTMLElement;
  private readonly range: HTMLElement;
  private readonly marks: HTMLElement;
  private drag: { offset: number; gesture: Gesture; release: () => void } | null = null;
  private short = false;
  private readonly scale: FaderScale;

  constructor(config: FaderConfig) {
    this.config = config;
    this.scale = config.scale ?? TRACK_SCALE;
    this.cap = el('div', { class: 'mx-fader__cap' });
    this.range = el('div', { class: 'mx-fader__range' });
    this.marks = el('div', { class: 'mx-fader__marks' });
    this.element = el(
      'div',
      {
        class: `mx-fader${config.mini ? ' mx-fader--mini' : ''}`,
        attrs: {
          'data-fader': config.name,
          role: 'slider',
          'aria-label': config.label,
          'aria-valuemin': String(this.scale.min),
          'aria-valuemax': String(this.scale.max),
          'aria-orientation': 'vertical',
          tabindex: '0',
        },
      },
      [el('div', { class: 'mx-fader__track' }), this.range, this.marks, this.cap],
    );
    this.drawMarks();
    this.element.addEventListener('pointerdown', (event) => this.down(event));
    this.element.addEventListener('pointermove', (event) => this.move(event));
    this.element.addEventListener('pointerup', (event) => this.up(event));
    this.element.addEventListener('pointercancel', () => this.cancelDrag());
    this.element.addEventListener('dblclick', () => {
      if (this.disabled) return;
      config.reset();
    });
    // The arrows nudge a fader that has the focus, and stay the fader's: the studio would seek.
    this.element.addEventListener('keydown', (event) => {
      const step = faderKeyStep(event.key);
      if (step === null || this.disabled) return;
      event.preventDefault();
      event.stopPropagation();
      this.nudge(step);
    });
    this.element.addEventListener(
      'wheel',
      (event) => {
        if (this.disabled) return;
        event.preventDefault();
        this.nudge(event.deltaY < 0 ? 0.5 : -0.5);
      },
      { passive: false },
    );
  }

  /**
   * Moves the value by `step` dB as one step. Values that differ (mixed) all move by the step, so
   * their differences stay; otherwise the value is set, within the scale.
   */
  private nudge(step: number): void {
    const spread = this.config.value();
    const { db, alt } = nudgeOf(spread, step, this.scale);
    this.config.begin?.();
    this.config.live(db, { alt, base: spread.value });
    this.config.end();
  }

  private get disabled(): boolean {
    return this.config.disabled?.() === true;
  }

  /** Whether the fader is short: the marks other than 0 and "-inf" are left out. */
  setShort(short: boolean): void {
    if (short === this.short) return;
    this.short = short;
    this.drawMarks();
  }

  private drawMarks(): void {
    if (this.config.mini === true) {
      const { max, min } = this.scale;
      this.marks.replaceChildren(...[max, 0, min].map((db) => this.mark(db, false)));
      return;
    }
    const ticks = this.short ? this.scale.shortTicks : this.scale.ticks;
    this.marks.replaceChildren(...ticks.map((db) => this.mark(db, true)));
    this.element.toggleAttribute('data-short', this.short);
    this.place();
  }

  private mark(db: number, label: boolean): HTMLElement {
    const node = el('div', { class: `mx-fader__mark${db === 0 ? ' mx-fader__mark--zero' : ''}` }, [
      el('i'),
      label ? el('span', { text: db <= this.scale.min ? '-inf' : String(db) }) : null,
    ]);
    node.dataset.db = String(db);
    return node;
  }

  /** The y of `db` inside the fader, px. */
  private yOf(db: number): number {
    const height = this.element.clientHeight;
    return PAD + (1 - dbToPlace(db, this.scale)) * Math.max(1, height - 2 * PAD);
  }

  private place(): void {
    for (const node of this.marks.children) {
      (node as HTMLElement).style.top = `${this.yOf(Number((node as HTMLElement).dataset.db))}px`;
    }
  }

  /** Draws the cap and the bar for the value now, and the marks for the fader's height. */
  update(): void {
    const spread = this.config.value();
    this.element.classList.toggle('mx-fader--mixed', spread.mixed);
    this.element.classList.toggle('mx-fader--off', this.disabled);
    this.element.setAttribute('aria-disabled', String(this.disabled));
    this.element.setAttribute('aria-valuenow', spread.value.toFixed(1));
    this.element.setAttribute(
      'aria-valuetext',
      spread.mixed ? 'mixed' : `${formatDb(spread.value)} dB`,
    );
    this.place();
    this.cap.style.top = `${this.yOf(spread.value)}px`;
    if (spread.mixed) {
      const top = this.yOf(spread.max);
      this.range.style.top = `${top}px`;
      this.range.style.height = `${Math.max(2, this.yOf(spread.min) - top)}px`;
    }
  }

  /** The level under a pointer event, with the offset a press on the cap keeps. */
  private dbAt(event: PointerEvent, offset: number): number {
    const box = this.element.getBoundingClientRect();
    const place = 1 - (event.clientY - box.top + offset - PAD) / Math.max(1, box.height - 2 * PAD);
    const db = placeToDb(place, this.scale);
    return event.shiftKey ? Math.round(db) : Math.round(db * 10) / 10;
  }

  private down(event: PointerEvent): void {
    if (event.button !== 0 || this.disabled) return;
    event.preventDefault();
    this.element.focus({ preventScroll: true });
    this.element.setPointerCapture(event.pointerId);
    const spread = this.config.value();
    const box = this.element.getBoundingClientRect();
    const capY = this.yOf(spread.value);
    const at = event.clientY - box.top;
    // A press on the cap keeps where on the cap it was; elsewhere the cap jumps to the pointer.
    const offset = Math.abs(at - capY) < 9 ? capY - at : 0;
    this.endDrag();
    const release = holdHalfDone({
      drop: () => this.endDrag(),
      leave: () => {
        this.endDrag();
        this.config.cancel();
      },
    });
    this.drag = { offset, gesture: { alt: event.altKey, base: spread.value }, release };
    this.config.begin?.();
    // A press on the cap changes nothing until the pointer moves.
    if (offset === 0) this.config.live(this.dbAt(event, 0), this.drag.gesture);
  }

  private move(event: PointerEvent): void {
    const drag = this.drag;
    if (drag === null) return;
    this.config.live(this.dbAt(event, drag.offset), drag.gesture);
  }

  private up(event: PointerEvent): void {
    if (!this.endDrag()) return;
    if (this.element.hasPointerCapture(event.pointerId)) {
      this.element.releasePointerCapture(event.pointerId);
    }
    this.config.end();
  }

  private cancelDrag(): void {
    if (this.endDrag()) this.config.end();
  }

  /** Ends the press with nothing written; returns whether there was one. */
  private endDrag(): boolean {
    if (this.drag === null) return false;
    this.drag.release();
    this.drag = null;
    return true;
  }
}
