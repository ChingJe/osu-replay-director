/**
 * The studio's listening volume, in the transport row right of the In and Out controls: a mute
 * button and a slider (0-100 %, 80 % to start with). It sets how loud the preview plays and nothing
 * else: the video's sound is mixed in the project (the time line's faders and its master), so
 * nothing here reaches an export, which the label beside the slider says. The volume is a
 * machine setting (`Prefs.volume.listen`); the mute is only remembered until the application
 * closes, as a master mute is in lazer.
 */

import { volumeGain } from '../audio/volume.ts';
import { el } from '../dom.ts';
import { icon } from '../ui/icons.ts';

/** What the control needs of the studio. */
export interface ListenControlHost {
  /** The listening volume now, percent. */
  volume(): number;
  /** The user moved the slider: to be kept as the listening volume. */
  setVolume(percent: number): void;
  /** The listening gain changed (the preview takes it up at once). */
  changed(): void;
}

/** Whether listening is muted: kept for the run of the application, not stored. */
const memory = { muted: false };

/** Mutes or un-mutes listening (the mute button does; so do the tests). */
export function setListenMuted(muted: boolean): void {
  memory.muted = muted;
}

/** The gain the preview plays at for a listening volume of `percent`: 0 while muted. */
export function listenGain(percent: number): number {
  return memory.muted ? 0 : volumeGain(percent);
}

export class ListenControl {
  readonly element: HTMLElement;
  private readonly mute: HTMLButtonElement;
  private readonly slider: HTMLInputElement;
  private readonly read: HTMLElement;
  private readonly host: ListenControlHost;
  private shown = '';

  constructor(host: ListenControlHost) {
    this.host = host;
    this.mute = el(
      'button',
      {
        class: 'icon-btn',
        attrs: {
          type: 'button',
          'aria-label': 'Mute listening',
          'aria-pressed': 'false',
          'data-tip': 'Mute listening (the video is not changed)',
          'data-studio': 'listen-mute',
        },
      },
      [],
    );
    this.mute.addEventListener('click', () => {
      setListenMuted(!memory.muted);
      this.update();
      host.changed();
    });
    this.slider = el('input', {
      class: 'slider studio-listen__slider',
      attrs: {
        type: 'range',
        min: '0',
        max: '100',
        step: '1',
        'aria-label': 'Listen volume',
        'data-tip':
          'Listen volume: only what you hear in the studio. The exported video is mixed by the time line.',
        'data-studio': 'listen-volume',
      },
    });
    this.slider.addEventListener('input', () => {
      // Moving the slider is wanting to hear: it takes the mute off.
      setListenMuted(false);
      host.setVolume(Number(this.slider.value));
      this.update();
      host.changed();
    });
    this.read = el('span', {
      class: 'studio-listen__pct num',
      attrs: { 'data-studio': 'listen-read' },
    });
    this.element = el('div', { class: 'studio-listen', attrs: { 'data-studio': 'listen' } }, [
      el('span', { class: 'studio-listen__label' }, [
        'LISTEN',
        el('small', { text: 'not in the video' }),
      ]),
      this.mute,
      this.slider,
      this.read,
    ]);
    this.update();
  }

  /** Shows the listening volume and the mute as they are now. Cheap when nothing changed. */
  update(): void {
    const percent = this.host.volume();
    const key = `${percent}/${memory.muted}`;
    if (key === this.shown) return;
    this.shown = key;
    const silent = memory.muted || percent === 0;
    this.mute.replaceChildren(icon(silent ? 'volume-x' : 'volume-2'));
    this.mute.setAttribute('aria-pressed', String(memory.muted));
    this.slider.value = String(percent);
    this.slider.style.setProperty('--fill', `${percent}%`);
    this.slider.setAttribute('aria-valuetext', memory.muted ? 'muted' : `${percent}%`);
    this.read.textContent = memory.muted ? 'mute' : `${percent}%`;
    this.element.toggleAttribute('data-muted', memory.muted);
  }
}
