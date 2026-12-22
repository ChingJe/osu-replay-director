/**
 * Auto's mods in the top bar. In the player they are a label, as the library chooses them. In the
 * studio the label is the `Mods` button: it opens the picker the library's Auto tab has, under the
 * button, with the video's length before and after and `Cancel` and `Apply`. Choosing changes
 * nothing; only `Apply` writes the mods to the project (the owner decides what that does).
 */

import type { AppliedMod, Beatmap } from '@ord/core';
import { el } from '../dom.ts';
import { autoModsText } from '../playback/auto-play.ts';
import { createAutoModsPicker } from '../ui/auto-mods-picker.ts';
import type { PickerBase } from '../ui/auto-mods-picker.ts';
import { closeWhenLeft } from '../ui/dismiss.ts';
import { icon } from '../ui/icons.ts';
import { overlayHost, placeVertically } from '../ui/popup-place.ts';
import { formatSeconds } from '../ui/time-format.ts';
import type { AutoModsVideo } from './auto-mods-video.ts';

export interface AutoModsControlConfig {
  /** The project's mods now. */
  readonly mods: readonly AppliedMod[];
  /** What the picker compares with; worked out when it opens. */
  base(): PickerBase;
  readonly beatmap: Beatmap;
  readonly video: AutoModsVideo;
  /** `Apply` was pressed with `mods`, which are not the project's. */
  onApply(mods: AppliedMod[]): void;
}

/** The label's hover text. */
const LABEL_TIP =
  "Auto's mods and speed of this project. The library's Auto tab sets them for new projects; in the studio, Mods changes this project's";
const BUTTON_TIP = "Auto's mods and speed of this project; Apply changes them";

/** The space left between the picker and the edge of the window, px. */
const EDGE = 8;

const sameMods = (a: readonly AppliedMod[], b: readonly AppliedMod[]): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

export class AutoModsControl {
  /** The top bar's piece: the label, and the button while the studio is open. */
  readonly element: HTMLElement;
  private readonly config: AutoModsControlConfig;
  private readonly label: HTMLElement;
  private readonly button: HTMLButtonElement;
  private popup: {
    readonly element: HTMLElement;
    readonly close: AbortController;
    readonly base: PickerBase;
    draft: AppliedMod[];
    frame: number;
  } | null = null;

  constructor(config: AutoModsControlConfig) {
    this.config = config;
    const text = autoModsText(config.mods);
    this.label = el(
      'span',
      {
        class: 'badge',
        attrs: { tabindex: '0', 'data-tip': LABEL_TIP, 'data-player': 'auto-mods' },
      },
      [text],
    );
    this.button = el(
      'button',
      {
        class: 'select__btn',
        attrs: {
          type: 'button',
          'aria-haspopup': 'dialog',
          'aria-expanded': 'false',
          'data-tip': `${text}: ${BUTTON_TIP}`,
          'data-player': 'auto-mods-button',
        },
      },
      [
        el('span', { class: 'faint', text: 'Mods' }),
        el('span', { class: 'val', text }),
        icon('chevron-down'),
      ],
    );
    this.button.addEventListener('click', () =>
      this.popup === null ? this.open() : this.close(true),
    );
    const shell = el('div', { class: 'select select--sm', attrs: { 'data-select': 'auto-mods' } }, [
      this.button,
    ]);
    shell.hidden = true;
    this.element = el('span', { class: 'auto-mods' }, [this.label, shell]);
  }

  /** The studio opened or closed: its top bar has the button, the player's the label. */
  setStudio(open: boolean): void {
    this.label.hidden = open;
    (this.button.parentElement as HTMLElement).hidden = !open;
    if (!open) this.close(false);
  }

  dispose(): void {
    this.close(false);
  }

  /** The text of the video's length line for the mods `draft`. */
  private videoLine(draft: readonly AppliedMod[]): string {
    const { video } = this.config;
    const now = video.currentMs();
    const known = (ms: number | null): string => (ms === null ? '—' : formatSeconds(ms));
    if (sameMods(draft, this.config.mods)) return `Video ${known(now)}`;
    const after = video.lengthWith(draft);
    return `Video ${known(now)} → ${known(after)}`;
  }

  private open(): void {
    if (this.popup !== null) return;
    const close = new AbortController();
    const element = el('div', {
      class: 'menu is-open auto-mods-pop',
      attrs: {
        role: 'dialog',
        'aria-label': 'Auto mods',
        // A click on an empty part of it keeps the keyboard here, away from the studio's keys.
        tabindex: '-1',
        'data-player': 'auto-mods-pop',
      },
    });
    this.popup = {
      element,
      close,
      base: this.config.base(),
      draft: [...this.config.mods],
      frame: 0,
    };
    this.render();
    overlayHost().append(element);
    this.place();
    this.button.setAttribute('aria-expanded', 'true');
    closeWhenLeft(
      (target) => element.contains(target) || this.button.contains(target),
      () => this.close(false),
      close.signal,
    );
    // Esc closes it wherever the keyboard is, before the studio's keys see it. On the body, not the
    // document: a drag of the speed takes the key there first.
    document.body.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        this.close(true);
      },
      { capture: true, signal: close.signal },
    );
    // Tab past either end leaves it, which closes it, as a menu of the app does; the keyboard
    // never goes on to act on the studio behind an open popup.
    element.addEventListener('focusout', (event) => {
      const to = event.relatedTarget as Node | null;
      if (to !== null) {
        if (!element.contains(to) && to !== this.button) this.close(false);
        return;
      }
      // No element takes it at once (a redraw of the popup, a click on its empty part): where it
      // is a moment later counts.
      setTimeout(() => {
        if (this.popup?.element === element && !element.contains(document.activeElement)) {
          this.close(false);
        }
      }, 0);
    });
    window.addEventListener('resize', () => this.place(), { signal: close.signal });
    element.querySelector<HTMLElement>('[data-auto-mod]')?.focus({ preventScroll: true });
  }

  /** Puts the picker under the button, its right edge on the button's, within the window. */
  private place(): void {
    const popup = this.popup;
    if (popup === null) return;
    const rect = this.button.getBoundingClientRect();
    const { element } = popup;
    element.style.left = '0px';
    const width = element.offsetWidth;
    element.style.left = `${Math.max(EDGE, Math.min(rect.right - width, window.innerWidth - width - EDGE))}px`;
    placeVertically(element, rect);
  }

  /** Draws the picker and its foot for the draft; keeps the focus on what had it. */
  private render(): void {
    const popup = this.popup;
    if (popup === null) return;
    const { draft, element } = popup;
    const held = element.contains(document.activeElement)
      ? (document.activeElement as HTMLElement)
      : null;
    const heldMod = held?.dataset.autoMod;
    const heldSpeed = held?.dataset.field === 'auto-speed';
    const picker = createAutoModsPicker({
      mods: draft,
      base: popup.base,
      beatmap: this.config.beatmap,
      onChange: (mods) => {
        popup.draft = mods;
        this.render();
        this.place();
      },
      onPreview: (mods) => this.preview(mods),
    });
    const video = el('span', {
      class: 'auto-mods-pop__video',
      text: this.videoLine(draft),
      attrs: { 'data-field': 'auto-mods-video' },
    });
    const cancel = el('button', {
      class: 'btn btn--sm',
      text: 'Cancel',
      attrs: { type: 'button', 'data-action': 'cancel' },
    });
    cancel.addEventListener('click', () => this.close(true));
    const apply = el('button', {
      class: 'btn btn--sm btn--primary',
      text: 'Apply',
      attrs: { type: 'button', 'data-action': 'apply' },
    });
    apply.disabled = sameMods(draft, this.config.mods);
    apply.addEventListener('click', () => {
      const mods = popup.draft;
      this.close(true);
      this.config.onApply(mods);
    });
    element.replaceChildren(
      picker.element,
      el('div', { class: 'auto-mods-pop__foot' }, [video, cancel, apply]),
    );
    if (heldMod !== undefined) {
      element
        .querySelector<HTMLElement>(`[data-auto-mod="${heldMod}"]`)
        ?.focus({ preventScroll: true });
    } else if (heldSpeed) {
      element
        .querySelector<HTMLElement>('[data-field="auto-speed"]')
        ?.focus({ preventScroll: true });
    }
  }

  /**
   * The speed is being dragged: the foot says what the video would last, and Apply follows the
   * mods. The fit is worked out once per frame at most, whatever the drag sends.
   */
  private preview(mods: AppliedMod[]): void {
    const popup = this.popup;
    if (popup === null) return;
    popup.draft = mods;
    cancelAnimationFrame(popup.frame);
    popup.frame = requestAnimationFrame(() => {
      const video = popup.element.querySelector('.auto-mods-pop__video');
      if (video !== null) video.textContent = this.videoLine(popup.draft);
      const apply = popup.element.querySelector<HTMLButtonElement>('[data-action="apply"]');
      if (apply !== null) apply.disabled = sameMods(popup.draft, this.config.mods);
    });
  }

  private close(focusButton: boolean): void {
    const popup = this.popup;
    if (popup === null) return;
    this.popup = null;
    cancelAnimationFrame(popup.frame);
    popup.close.abort();
    popup.element.remove();
    this.button.setAttribute('aria-expanded', 'false');
    if (focusButton) this.button.focus();
  }
}
