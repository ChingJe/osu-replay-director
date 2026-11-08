/**
 * The curve editor: shows the curve that leaves the selected keyframe (how the value goes to the
 * next keyframe) and edits it: the presets (linear, ease in, ease out, ease in-out, hold), the two
 * handles of a cubic Bézier curve that are dragged in the plot, and the four numbers that can be
 * typed. A change to a group's thin row (several keys at one instant) goes to all of them. The
 * drag of a handle is one step of the history, like each preset and each typed number.
 */

import type { Curve } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { attachScrub } from '../../ui/number-scrub.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { setCurve } from './key-actions.ts';
import { isLastSelection, keyOf, propertyLabel } from './key-model.ts';
import type { KeySelection } from './key-model.ts';
import {
  CURVE_CHOICES,
  curvePath,
  curvePoint,
  plotPoint,
  presetOf,
  withHandle,
  withNumber,
} from './curve.ts';
import type { CurvePlot } from './curve.ts';
import type { Drag } from './pointer.ts';

/** What the editor needs of the timeline. */
export interface CurveEditorHost {
  readonly state: StudioState;
  /** The keyframes selected now; null for none. */
  selection(): KeySelection | null;
  /** Keeps `drag` going until the pointer is released. */
  beginDrag(drag: Drag): void;
  /** The editor's close button: nothing is selected any more. */
  close(): void;
}

const SVG = 'http://www.w3.org/2000/svg';

/** The plot square in the drawing's units (a 200 × 200 drawing with room around it). */
const PLOT: CurvePlot = { left: 50, bottom: 150, size: 100 };

function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  return node;
}

export class CurveEditor {
  readonly element: HTMLElement;
  private readonly host: CurveEditorHost;
  private readonly title: HTMLElement;
  private readonly note: HTMLElement;
  private readonly presets: HTMLButtonElement[];
  private readonly plot: SVGSVGElement;
  private readonly path: SVGPathElement;
  private readonly arms: SVGLineElement[];
  private readonly handles: SVGCircleElement[];
  private readonly fields: HTMLInputElement[];

  constructor(host: CurveEditorHost) {
    this.host = host;
    this.title = el('span', { class: 'tl-curve__title' });
    const close = el('button', {
      class: 'tl-btn',
      text: '×',
      attrs: { type: 'button', 'aria-label': 'Close the curve editor', 'data-curve': 'close' },
    });
    close.addEventListener('click', () => host.close());
    this.note = el('div', { class: 'tl-curve__note' });
    this.presets = CURVE_CHOICES.map((choice) => {
      const button = el('button', {
        class: 'tl-curve__preset',
        text: choice.label,
        attrs: { type: 'button', 'data-curve-preset': choice.id },
      });
      button.addEventListener('click', () => this.choose(choice.curve));
      return button;
    });
    this.plot = svg('svg', { viewBox: '0 0 200 200', 'data-curve': 'plot' });
    this.plot.append(
      svg('rect', {
        x: String(PLOT.left),
        y: String(PLOT.bottom - PLOT.size),
        width: String(PLOT.size),
        height: String(PLOT.size),
        class: 'tl-curve__frame',
      }),
      svg('path', {
        d: `M${plotPoint(PLOT, 0, 0).join(',')}L${plotPoint(PLOT, 1, 1).join(',')}`,
        class: 'tl-curve__diagonal',
      }),
    );
    this.arms = [0, 1].map(() => svg('line', { class: 'tl-curve__arm' }));
    this.path = svg('path', { class: 'tl-curve__line', 'data-curve': 'path' });
    this.handles = [0, 1].map((which) =>
      svg('circle', {
        class: 'tl-curve__handle',
        r: '6',
        'data-curve-handle': String(which),
      }),
    );
    this.plot.append(...this.arms, this.path, ...this.handles);
    for (const [which, handle] of this.handles.entries()) {
      handle.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        this.dragHandle(which as 0 | 1);
      });
    }
    this.fields = ['x1', 'y1', 'x2', 'y2'].map((name, index) => {
      const input = el('input', {
        class: 'tl-curve__field',
        attrs: {
          type: 'number',
          step: '0.01',
          'aria-label': name,
          'data-curve-field': String(index),
        },
      });
      input.addEventListener('change', () => this.type(index, input));
      // Dragged sideways, a pixel is a hundredth: x stays within 0 to 1, y may overshoot.
      attachScrub(
        input,
        {
          perPixel: 0.01,
          min: index % 2 === 0 ? 0 : -0.5,
          max: index % 2 === 0 ? 1 : 1.5,
          decimals: 2,
          live: (value) => this.drag(index, value),
          end: () => {
            this.host.state.finish('Edit curve');
          },
          cancel: () => this.host.state.cancel(),
        },
        () => undefined,
      );
      return input;
    });
    const numbers = el(
      'div',
      { class: 'tl-curve__numbers' },
      this.fields.map((input, index) =>
        el('label', {}, [el('span', { text: ['x1', 'y1', 'x2', 'y2'][index]! }), input]),
      ),
    );
    this.element = el('div', { class: 'tl-curve', attrs: { 'data-studio': 'curve-editor' } }, [
      el('div', { class: 'tl-curve__head' }, [this.title, close]),
      el('div', { class: 'tl-curve__presets' }, this.presets),
      this.plot,
      numbers,
      this.note,
    ]);
    this.element.hidden = true;
  }

  /** The curve being shown and the keys it is of; null when there is none to edit. */
  private current(): { selection: KeySelection; curve: Curve; last: boolean } | null {
    const selection = this.host.selection();
    const ref = selection?.refs[0];
    if (selection === null || ref === undefined) return null;
    const key = keyOf(this.host.state.timeline, ref);
    if (key === null) return null;
    return {
      selection,
      curve: key.curve,
      last: isLastSelection(this.host.state.timeline, selection),
    };
  }

  private choose(curve: Curve): void {
    const now = this.current();
    if (now === null || now.last) return;
    setCurve(this.host.state, now.selection, curve === 'hold' ? 'hold' : [...curve], false);
  }

  private type(index: number, input: HTMLInputElement): void {
    const now = this.current();
    // An empty field is no number (Number('') is 0, which would be taken for one).
    const text = input.value.trim().replace(',', '.');
    const value = text === '' ? Number.NaN : Number(text);
    if (now === null || now.last || !Number.isFinite(value) || now.curve === 'hold') {
      this.update();
      return;
    }
    setCurve(this.host.state, now.selection, withNumber(now.curve, index, value), false);
  }

  /** Shows number `index` of the curve as `value` while a field is dragged. */
  private drag(index: number, value: number): void {
    const now = this.current();
    if (now === null || now.last || now.curve === 'hold') return;
    setCurve(this.host.state, now.selection, withNumber(now.curve, index, value), true);
  }

  /** A press on a handle: it follows the pointer in the plot until the pointer is released. */
  private dragHandle(which: 0 | 1): void {
    const now = this.current();
    if (now === null || now.last) return;
    const { state } = this.host;
    const box = this.plot.getBoundingClientRect();
    const { selection } = now;
    let moved = false;
    this.host.beginDrag({
      move: (event) => {
        // The plot is drawn in a 200-unit square scaled to the element.
        const px = ((event.clientX - box.left) / box.width) * 200;
        const py = ((event.clientY - box.top) / box.height) * 200;
        const [x, y] = curvePoint(PLOT, px, py);
        const base = this.current()?.curve ?? now.curve;
        setCurve(state, selection, withHandle(base, which, x, y), true);
        moved = true;
      },
      finish: () => {
        const changed = moved && state.dragging;
        state.finish('Edit curve');
        return changed;
      },
      cancel: () => state.cancel(),
    });
  }

  /** Shows the selected keyframe's curve, or hides the editor when none is selected. */
  update(): void {
    const now = this.current();
    this.element.hidden = now === null;
    if (now === null) return;
    const ref = now.selection.refs[0]!;
    const more = now.selection.refs.length > 1 ? ` (+${now.selection.refs.length - 1})` : '';
    this.title.textContent = `${propertyLabel(ref.property)}${more} · curve to the next keyframe`;
    const hold = now.curve === 'hold';
    const preset = presetOf(now.curve);
    for (const [index, button] of this.presets.entries()) {
      button.setAttribute('aria-pressed', String(CURVE_CHOICES[index]!.id === preset));
      button.disabled = now.last;
    }
    this.plot.dataset.hold = String(hold);
    this.plot.dataset.last = String(now.last);
    this.path.setAttribute('d', now.last ? '' : curvePath(now.curve, PLOT));
    const numbers = hold || now.last ? [0, 0, 1, 1] : (now.curve as number[]);
    for (const which of [0, 1] as const) {
      const [x, y] = plotPoint(PLOT, numbers[which * 2]!, numbers[which * 2 + 1]!);
      const handle = this.handles[which]!;
      handle.setAttribute('cx', String(x));
      handle.setAttribute('cy', String(y));
      handle.style.display = hold || now.last ? 'none' : '';
      const arm = this.arms[which]!;
      const [ax, ay] = plotPoint(PLOT, which, which);
      arm.setAttribute('x1', String(ax));
      arm.setAttribute('y1', String(ay));
      arm.setAttribute('x2', String(x));
      arm.setAttribute('y2', String(y));
      arm.style.display = hold || now.last ? 'none' : '';
    }
    for (const [index, input] of this.fields.entries()) {
      input.disabled = hold || now.last;
      if (document.activeElement !== input) input.value = numbers[index]!.toFixed(2);
    }
    this.note.textContent = now.last
      ? 'The last keyframe has no curve: the value stays at it.'
      : hold
        ? 'Hold: the value stays until the next keyframe.'
        : 'Drag the handles: x stays within 0 to 1, y may overshoot (-0.5 to 1.5).';
  }
}
