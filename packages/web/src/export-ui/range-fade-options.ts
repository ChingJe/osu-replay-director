/**
 * The export dialog's "Fade ends" row: the options for the fade at the two ends of a written
 * range, which are a switch, how long (in seconds), and for a range a small drawing of the two
 * ramps. A range can start or end in the middle of a clip, so without a fade its first and last
 * frames are hard cuts; the fade takes the picture from black and back, and the sound with it, on
 * top of the fades the clips have. A whole video has no such ends, so the options are dimmed and
 * out of reach for it (the "?" beside the label still explains why).
 */

import { RANGE_FADE_LIMITS } from '@ord/core/edit';
import { helpButton } from '../help/help-button.ts';
import type { RangeFadePrefs } from '../prefs/export-prefs.ts';
import { createSwitch } from '../ui/switch.ts';
import { el } from '../dom.ts';
import { exportRow } from './export-row.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';
/** The drawing's width in its own units. */
const DRAWING_WIDTH = 300;

/** The length the fade really has: each end takes at most half of the range. */
export function effectiveFadeMs(fadeMs: number, rangeMs: number): number {
  return Math.min(fadeMs, rangeMs / 2);
}

/** `value` seconds as the user typed them, as milliseconds within the limits; null when it is not a number. */
export function fadeMsFromSeconds(seconds: number): number | null {
  if (!Number.isFinite(seconds)) return null;
  const ms = Math.round(seconds * 1000);
  return Math.min(RANGE_FADE_LIMITS.max, Math.max(RANGE_FADE_LIMITS.min, ms));
}

export class RangeFadeOptions {
  readonly element: HTMLElement;
  private readonly onChange: (value: RangeFadePrefs) => void;
  private readonly length: HTMLInputElement;
  private readonly drawing: SVGSVGElement;
  private readonly ramps: SVGPathElement;
  private readonly controls: HTMLElement;
  private current: RangeFadePrefs;
  /** The length of the range, ms; null while the whole video is written. */
  private rangeMs: number | null = null;

  constructor(initial: RangeFadePrefs, onChange: (value: RangeFadePrefs) => void) {
    this.current = initial;
    this.onChange = onChange;
    const toggle = createSwitch({
      label: "Fade the range's head and tail",
      stateText: { on: 'On', off: 'Off' },
      name: 'export-range-fade',
      checked: initial.enabled,
      onChange: (enabled) => this.set({ ...this.current, enabled }),
    });
    this.length = el('input', {
      class: 'export-range-fade__length',
      attrs: {
        type: 'number',
        min: String(RANGE_FADE_LIMITS.min / 1000),
        max: String(RANGE_FADE_LIMITS.max / 1000),
        step: '0.1',
        'aria-label': 'Length of the fade, seconds',
        'data-export': 'range-fade-length',
      },
    });
    this.length.addEventListener('change', () => {
      const ms = fadeMsFromSeconds(this.length.valueAsNumber);
      this.set(ms === null ? this.current : { ...this.current, ms });
    });
    this.ramps = document.createElementNS(SVG_NS, 'path');
    this.ramps.setAttribute('class', 'export-range-fade__ramps');
    const frame = document.createElementNS(SVG_NS, 'rect');
    frame.setAttribute('class', 'export-range-fade__frame');
    frame.setAttribute('x', '0');
    frame.setAttribute('y', '6');
    frame.setAttribute('width', String(DRAWING_WIDTH));
    frame.setAttribute('height', '24');
    frame.setAttribute('rx', '2');
    this.drawing = document.createElementNS(SVG_NS, 'svg');
    this.drawing.setAttribute('viewBox', `0 0 ${DRAWING_WIDTH} 34`);
    this.drawing.setAttribute('preserveAspectRatio', 'none');
    this.drawing.setAttribute('class', 'export-range-fade__drawing');
    this.drawing.setAttribute('aria-hidden', 'true');
    this.drawing.append(frame, this.ramps);
    this.controls = el(
      'div',
      { class: 'export-range-fade', attrs: { 'data-export': 'range-fade' } },
      [
        toggle,
        el('label', { class: 'input input--sm export-range-fade__input' }, [
          this.length,
          el('span', { class: 'faint', text: 's' }),
        ]),
        this.drawing,
      ],
    );
    this.element = exportRow(
      'Fade ends',
      [this.controls],
      helpButton(
        'export-range-fade',
        'Fade the range’s ends',
        [
          'A range can start or end in the middle of a clip, so its first and last frames are hard cuts. This fades them, sound and picture, on top of the fades the clips have.',
          'A whole video has only the fades its clips have, so this is off for it.',
        ],
        'export-video',
      ),
    );
    this.element.classList.add('export-fade-row');
    this.render();
  }

  /** What the options say now. */
  get value(): RangeFadePrefs {
    return this.current;
  }

  /** The length of the fade the job writes, ms: 0 for the whole video or with the fade off. */
  get fadeMs(): number {
    return this.rangeMs !== null && this.current.enabled ? this.current.ms : 0;
  }

  /** Shows the options for a range `rangeMs` long, or out of reach for the whole video (null). */
  update(rangeMs: number | null): void {
    this.rangeMs = rangeMs;
    this.render();
  }

  private set(next: RangeFadePrefs): void {
    this.current = next;
    this.render();
    this.onChange(next);
  }

  private render(): void {
    const { enabled, ms } = this.current;
    const { rangeMs } = this;
    const inRange = rangeMs !== null;
    this.controls.inert = !inRange;
    this.element.classList.toggle('is-disabled', !inRange);
    this.drawing.toggleAttribute('hidden', !inRange);
    this.length.disabled = !inRange || !enabled;
    this.length.value = (ms / 1000).toFixed(1);
    const shown = inRange && enabled ? effectiveFadeMs(ms, rangeMs) : 0;
    const share = inRange && shown > 0 ? (shown / rangeMs) * DRAWING_WIDTH : 0;
    this.ramps.setAttribute(
      'd',
      share === 0
        ? ''
        : `M0,30 L${share},6 L${share},30 Z M${DRAWING_WIDTH - share},6 L${DRAWING_WIDTH},30 L${DRAWING_WIDTH - share},30 Z`,
    );
  }
}
