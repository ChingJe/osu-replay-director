/**
 * The popover of a transition chip: what plays between two kept segments (cut, fade through
 * black, crossfade, fast-forward at 8, 16 or 32×, or a time skip card), each kind's length, a
 * preview of each, and "Apply to all transitions". A fast-forward needs a skipped part of at
 * least a second. Esc, a click elsewhere or leaving the window closes it.
 */

import { FAST_FORWARD_SPEEDS, MIN_FAST_FORWARD_MS, TRANSITION_LIMITS } from '@ord/core';
import type { FastForwardSpeed, Transition, TransitionKind } from '@ord/core';
import { el } from '../dom.ts';
import { controlUsesKey } from '../keys/control-keys.ts';
import { closeWhenLeft } from '../ui/dismiss.ts';
import { formatLength, formatTenths, segmentLetter } from './segment-edit.ts';
import type { EditResult, SegmentEditorState } from './segment-edit.ts';
import { TRANSITION_INFO, canFastForward } from './transition-labels.ts';

export interface TransitionPopoverConfig {
  readonly state: SegmentEditorState;
  readonly clockRate: number;
  /** The transition changed: show it, and tell the user `result`. */
  changed(result?: EditResult): void;
  /** Plays the transition after segment `index` and a little of the segments around it. */
  preview(index: number): void;
  /** The popover closed. */
  closed(): void;
}

/** Space between the chip and the popover, and the least between it and the window's edge, px. */
const GAP = 8;

const KINDS: readonly TransitionKind[] = ['cut', 'fade', 'crossfade', 'fastForward', 'card'];

/** The length a slider sets, by kind. */
const LENGTH_KEYS = { fade: 'fadeMs', crossfade: 'crossfadeMs', card: 'cardMs' } as const;

export class TransitionPopover {
  readonly element: HTMLElement;
  private readonly config: TransitionPopoverConfig;
  private index: number | null = null;
  private anchor: HTMLElement | null = null;
  private dismiss: AbortController | null = null;

  constructor(config: TransitionPopoverConfig) {
    this.config = config;
    this.element = el('div', {
      class: 'popover seg-popover',
      attrs: { role: 'dialog', 'aria-label': 'Transition', 'data-segments': 'transition' },
    });
    this.element.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        this.close();
      } else if (controlUsesKey(event.target as Element | null, event.key)) {
        event.stopPropagation();
      }
    });
  }

  /** The segment whose transition is open; null while closed. */
  get openIndex(): number | null {
    return this.index;
  }

  /** Opens the transition after segment `index` by `anchor` (its chip); again on it, closes. */
  toggle(index: number, anchor: HTMLElement): void {
    if (this.index === index) {
      this.close();
      return;
    }
    this.index = index;
    this.anchor = anchor;
    this.render();
    this.element.classList.add('is-open');
    this.position();
    this.dismiss?.abort();
    this.dismiss = new AbortController();
    closeWhenLeft(
      (target) =>
        this.element.contains(target) ||
        (target instanceof Element && target.closest('[data-transition]') !== null),
      () => this.close(),
      this.dismiss.signal,
    );
  }

  close(): void {
    if (this.index === null) return;
    this.index = null;
    this.anchor = null;
    this.element.classList.remove('is-open');
    this.dismiss?.abort();
    this.dismiss = null;
    this.config.closed();
  }

  /** Shows the transition as it is now (after an undo, say), by its chip `anchor`. */
  refresh(anchor: HTMLElement | null): void {
    const index = this.index;
    if (index === null) return;
    const segments = this.config.state.segments;
    if (!anchor || !segments[index + 1]) {
      this.close();
      return;
    }
    this.anchor = anchor;
    this.render();
    this.position();
  }

  destroy(): void {
    this.dismiss?.abort();
    this.element.remove();
  }

  private position(): void {
    const anchor = this.anchor;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const width = this.element.offsetWidth;
    const height = this.element.offsetHeight;
    const left = Math.max(
      GAP,
      Math.min(window.innerWidth - width - GAP, rect.left + rect.width / 2 - width / 2),
    );
    this.element.style.left = `${left}px`;
    this.element.style.top = `${Math.max(GAP, rect.top - height - GAP)}px`;
  }

  private set(transition: Transition, label: string): void {
    const index = this.index;
    if (index === null) return;
    this.config.changed(this.config.state.setTransition(index, transition, label));
  }

  private render(): void {
    const index = this.index;
    if (index === null) return;
    const { state, clockRate } = this.config;
    const before = state.segments[index];
    const after = state.segments[index + 1];
    if (!before || !after) return;
    const transition = before.transition;
    const gap = after.start - before.end;
    const roomToFastForward = canFastForward(before, after, clockRate);

    const close = el('button', {
      class: 'icon-btn icon-btn--sm',
      text: '✕',
      attrs: { type: 'button', 'aria-label': 'Close' },
    });
    close.addEventListener('click', () => this.close());
    const rows = KINDS.map((kind) => {
      const info = TRANSITION_INFO[kind];
      const disabled = kind === 'fastForward' && !roomToFastForward;
      const preview = el('button', {
        class: 'btn btn--sm',
        text: '▶ Preview',
        attrs: { type: 'button', 'data-preview': kind },
      });
      preview.disabled = disabled;
      preview.addEventListener('click', (event) => {
        event.stopPropagation();
        if (transition.kind !== kind) this.set({ ...transition, kind }, info.name);
        this.config.preview(index);
      });
      const row = el(
        'div',
        {
          class: 'seg-option',
          attrs: {
            role: 'radio',
            tabindex: '0',
            'aria-checked': String(transition.kind === kind),
            'aria-disabled': String(disabled),
            'data-kind': kind,
          },
        },
        [
          el('i', { class: 'seg-option__radio' }),
          el('div', { class: 'seg-option__name' }, [
            el('b', { text: `${info.mark} ${info.name}` }),
            el('small', {
              text: disabled ? 'Needs a skipped part of at least 1 s.' : info.description,
            }),
          ]),
          preview,
          this.parameters(kind, transition, gap),
        ],
      );
      row.style.setProperty('--tc', info.colour);
      const pick = (): void => {
        if (!disabled && transition.kind !== kind) {
          this.set({ ...transition, kind }, `Transition: ${info.name}`);
        }
      };
      row.addEventListener('click', (event) => {
        if ((event.target as Element).closest('input, button')) return;
        pick();
      });
      row.addEventListener('keydown', (event) => {
        if (event.target !== row || (event.key !== ' ' && event.key !== 'Enter')) return;
        event.preventDefault();
        event.stopPropagation();
        pick();
      });
      return row;
    });
    const all = el('button', {
      class: 'btn btn--sm',
      text: 'Apply to all transitions',
      attrs: { type: 'button', 'data-segments': 'apply-all' },
    });
    all.addEventListener('click', () => {
      const result = state.setTransition('all', transition, 'Apply transition to all');
      this.config.changed({
        changed: result.changed,
        message: `All transitions: ${TRANSITION_INFO[transition.kind].name}`,
      });
    });
    const hud =
      state.hudContinuity === 'continue' ? 'continue values' : 'hidden during transitions';
    this.element.replaceChildren(
      el('div', { class: 'seg-popover__head' }, [
        el('b', {
          text: `Transition ${segmentLetter(index)} → ${segmentLetter(index + 1)}`,
        }),
        close,
      ]),
      el('div', {
        class: 'seg-popover__gap',
        text: `${formatTenths(before.end)} → ${formatTenths(after.start)} · ${
          gap > 50 ? `skips ${formatLength(gap)}` : 'no gap (split point)'
        }`,
      }),
      ...rows,
      el('div', { class: 'seg-popover__foot' }, [all, el('span', { text: `HUD: ${hud}` })]),
    );
  }

  /** The row's own settings: a length slider, the fast-forward speeds, or a note. */
  private parameters(kind: TransitionKind, transition: Transition, gap: number): HTMLElement {
    if (kind === 'cut') {
      return el('div', { class: 'seg-option__params muted', text: '0 s · adds nothing' });
    }
    if (kind === 'fastForward') {
      const speeds = FAST_FORWARD_SPEEDS.map((speed) => {
        const button = el('button', {
          text: `${speed}×`,
          attrs: {
            type: 'button',
            role: 'radio',
            'aria-checked': String(transition.speed === speed),
            'data-speed': String(speed),
          },
        });
        button.addEventListener('click', (event) => {
          event.stopPropagation();
          this.set({ ...transition, kind: 'fastForward', speed }, `Fast-forward ${speed}×`);
        });
        return button;
      });
      const video = gap / this.config.clockRate;
      const length = (speed: FastForwardSpeed): string =>
        formatLength(Math.max(MIN_FAST_FORWARD_MS, video / speed));
      return el('div', { class: 'seg-option__params' }, [
        'Speed',
        el(
          'div',
          { class: 'segmented', attrs: { role: 'radiogroup', 'aria-label': 'Speed' } },
          speeds,
        ),
        el('span', {
          class: 'muted',
          text: video >= 1000 ? `${formatLength(gap)} → ${length(transition.speed)}` : '',
        }),
      ]);
    }
    const key = LENGTH_KEYS[kind];
    const { min, max } = TRANSITION_LIMITS[key];
    const value = el('span', { class: 'seg-option__value num' });
    const input = el('input', {
      class: 'slider',
      attrs: {
        type: 'range',
        min: String(min),
        max: String(max),
        step: '100',
        'aria-label': `${TRANSITION_INFO[kind].name} length`,
        'data-length': kind,
      },
    });
    const show = (): void => {
      const ms = Number(input.value);
      value.textContent = `${(ms / 1000).toFixed(1)} s`;
      input.style.setProperty('--fill', `${((ms - min) / (max - min)) * 100}%`);
    };
    input.value = String(transition[key]);
    show();
    input.addEventListener('input', show);
    input.addEventListener('change', () => {
      this.set({ ...transition, kind, [key]: Number(input.value) }, 'Transition length');
    });
    return el('div', { class: 'seg-option__params' }, ['Length', input, value]);
  }
}
