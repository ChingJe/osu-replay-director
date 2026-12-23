/**
 * The player's volume button and its popover: a slider each for the master volume, the
 * music and the effects (the hit sounds), with their values. Changes apply at once. The
 * sliders keep their arrow keys from the player (no seeking); other keys, Space among them,
 * go on to it. Esc, a click elsewhere or leaving the window closes the popover.
 */

import type { VolumeChannel, VolumeSettings } from '../audio/volume.ts';
import { currentMutes, setMuted } from '../audio/volume-sync.ts';
import { VOLUME_CHANNELS } from '../audio/volume.ts';
import { el } from '../dom.ts';
import { controlUsesKey } from '../keys/control-keys.ts';
import { closeWhenLeft } from '../ui/dismiss.ts';
import { icon } from '../ui/icons.ts';
import { onSlider } from '../ui/slider-press.ts';

const LABELS: Readonly<Record<VolumeChannel, string>> = {
  master: 'Master',
  music: 'Music',
  effects: 'Effects',
};

/** Space between the button and the popover, and the least between the popover and the window's edge, in px. */
const GAP = 8;

export interface VolumeControlConfig {
  readonly volume: VolumeSettings;
  onChange(volume: VolumeSettings): void;
}

interface Slider {
  readonly input: HTMLInputElement;
  readonly value: HTMLElement;
}

export class VolumeControl {
  readonly element: HTMLElement;
  private readonly button: HTMLButtonElement;
  private readonly popover: HTMLElement;
  private readonly sliders = new Map<VolumeChannel, Slider>();
  private volume: VolumeSettings;
  /** Ends the listeners that close the open popover; null while closed. */
  private dismiss: AbortController | null = null;

  constructor(config: VolumeControlConfig) {
    this.volume = config.volume;
    this.button = el(
      'button',
      {
        class: 'icon-btn',
        attrs: {
          type: 'button',
          'aria-label': 'Volume',
          'aria-haspopup': 'dialog',
          'aria-expanded': 'false',
          'aria-controls': 'volume-popover',
          'data-tip': 'Volume',
          'data-player': 'volume',
        },
      },
      [icon('volume-2')],
    );
    this.button.addEventListener('click', () => (this.isOpen ? this.close(true) : this.open()));

    const rows = VOLUME_CHANNELS.map((channel) => {
      const id = `volume-${channel}`;
      const input = el('input', {
        class: 'slider',
        attrs: { type: 'range', min: '0', max: '100', step: '1', id, 'data-volume': channel },
      });
      const value = el('span', {
        class: 'volume-popover__value num',
        attrs: { 'aria-hidden': 'true' },
      });
      const set = (percent: number): void => {
        this.volume = { ...this.volume, [channel]: percent };
        this.render();
        config.onChange(this.volume);
      };
      let muted = false;
      input.addEventListener('pointerdown', () => (muted = currentMutes().master));
      const takeBack = (was: number): void => {
        set(was);
        setMuted('master', muted);
      };
      onSlider(input, {
        at: () => this.volume[channel],
        move: set,
        takeBack,
        drop: takeBack,
      });
      this.sliders.set(channel, { input, value });
      return el('div', { class: 'volume-popover__row' }, [
        el('label', { text: LABELS[channel], attrs: { for: id } }),
        input,
        value,
      ]);
    });
    this.popover = el(
      'div',
      {
        class: 'volume-popover',
        attrs: {
          id: 'volume-popover',
          role: 'dialog',
          'aria-label': 'Volume',
          'data-volume': 'popover',
          tabindex: '-1',
        },
      },
      [el('h4', { text: 'Volume' }), ...rows],
    );
    this.popover.hidden = true;
    this.popover.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        this.close(true);
      } else if (controlUsesKey(event.target as Element | null, event.key)) {
        event.stopPropagation();
      }
    });
    this.element = el('div', { class: 'volume' }, [this.button, this.popover]);
    this.render();
  }

  /** Shows `volume` (set elsewhere, e.g. in the settings) without calling `onChange`. */
  setVolume(volume: VolumeSettings): void {
    this.volume = volume;
    this.render();
  }

  private get isOpen(): boolean {
    return !this.popover.hidden;
  }

  private render(): void {
    for (const [channel, { input, value }] of this.sliders) {
      const percent = this.volume[channel];
      input.value = String(percent);
      input.setAttribute('aria-valuetext', `${percent}%`);
      input.style.setProperty('--fill', `${percent}%`);
      value.textContent = String(percent);
    }
  }

  private open(): void {
    if (this.isOpen) return;
    this.popover.hidden = false;
    this.button.setAttribute('aria-expanded', 'true');
    // Above the button (the control bar is at the bottom), or below it when there is no room.
    const rect = this.button.getBoundingClientRect();
    const width = this.popover.offsetWidth;
    const height = this.popover.offsetHeight;
    const left = Math.max(
      GAP,
      Math.min(window.innerWidth - width - GAP, rect.left + rect.width / 2 - width / 2),
    );
    const above = rect.top - height - GAP;
    this.popover.style.left = `${left}px`;
    this.popover.style.top = `${above >= GAP ? above : rect.bottom + GAP}px`;
    this.sliders.get('master')?.input.focus();
    this.dismiss = new AbortController();
    closeWhenLeft(
      (target) => this.element.contains(target),
      (cause) => this.close(cause === 'blur' && this.popover.contains(document.activeElement)),
      this.dismiss.signal,
    );
  }

  private close(focusButton: boolean): void {
    if (!this.isOpen) return;
    this.popover.hidden = true;
    this.button.setAttribute('aria-expanded', 'false');
    this.dismiss?.abort();
    this.dismiss = null;
    if (focusButton) this.button.focus();
  }

  destroy(): void {
    this.dismiss?.abort();
    this.dismiss = null;
  }
}
