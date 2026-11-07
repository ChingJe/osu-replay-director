/**
 * The volume display without its drawing: which round meters it has, which one is picked,
 * when it shows and when it hides, and what each key, wheel turn or drag does to the volumes.
 * Times come in as arguments, so that the rules can be tested without waiting.
 *
 * Outside the studio there are three meters (Master, Music, Effects); the studio has one, the
 * listening volume. A key on a hidden display shows it and acts (the first press already changes
 * the volume); switching meters only works while it shows.
 */

import { INITIAL_STEP, VOLUME_CHANNELS, volumeStep } from '../audio/volume.ts';
import type { StepState, VolumeMutes, VolumeSettings } from '../audio/volume.ts';

/** A meter of the display. */
export type Meter = keyof VolumeSettings;

/** How long the display stays after the last use, ms. */
export const HIDE_DELAY_MS = 1000;

/** A scroll of at least this many pixels is one notch of a wheel; less is a touchpad's. */
const NOTCH_PX = 50;
/** A drag of this many pixels is the whole range (0-100 %). */
const DRAG_RANGE_PX = 200;

/** What the model needs of the program. */
export interface OverlayHost {
  volume(): VolumeSettings;
  muted(): Readonly<VolumeMutes>;
  setVolume(meter: Meter, percent: number): void;
  setMuted(meter: keyof VolumeMutes, muted: boolean): void;
  /** Whether the studio is open (the display then has the listening volume only). */
  studio(): boolean;
}

/** The keys of the display, as `COMMON_SHORTCUTS` names them. */
export type OverlayKey = 'up' | 'down' | 'previous' | 'next' | 'mute';

export class VolumeOverlayModel {
  private shown = false;
  private picked: Meter = 'master';
  /** Each meter's run of steps: a meter speeds up only with its own quick steps. */
  private readonly steps = new Map<Meter, StepState>();
  private touched = 0;

  private readonly host: OverlayHost;

  constructor(host: OverlayHost) {
    this.host = host;
  }

  get visible(): boolean {
    return this.shown;
  }

  /** The meters now, left to right. */
  meters(): readonly Meter[] {
    return this.host.studio() ? ['listen'] : VOLUME_CHANNELS;
  }

  /** The meter picked (the first when the one picked is not there, as after the studio closed). */
  get selected(): Meter {
    const meters = this.meters();
    return meters.includes(this.picked) ? this.picked : meters[0]!;
  }

  /** The meter the mute belongs to: Master, or the listening volume in the studio. */
  get muteMeter(): keyof VolumeMutes {
    return this.host.studio() ? 'listen' : 'master';
  }

  /** Shows the display (picking the first meter if it was hidden) and starts its time. */
  show(now: number): void {
    if (!this.shown) {
      this.shown = true;
      this.picked = this.meters()[0]!;
    }
    this.touched = now;
  }

  /** Keeps the display up for another while (the pointer moved over it). */
  touch(now: number): void {
    this.touched = now;
  }

  /** Hides the display now. */
  hide(): void {
    this.shown = false;
  }

  /**
   * Hides the display once its time is over (not while the pointer is on it). Returns whether
   * it hid.
   */
  tick(now: number, pointerOn: boolean): boolean {
    if (!this.shown || pointerOn || now - this.touched < HIDE_DELAY_MS) return false;
    this.shown = false;
    return true;
  }

  /** Picks `meter` (the pointer is on it). */
  pick(meter: Meter, now: number): void {
    if (this.meters().includes(meter)) this.picked = meter;
    this.touched = now;
  }

  /**
   * Handles `key`. Returns false when the key is not the display's (switching meters while it
   * hides, or in the studio, where there is one meter), so that the page keeps it.
   */
  press(key: OverlayKey, now: number): boolean {
    switch (key) {
      case 'up':
      case 'down':
        this.show(now);
        this.adjust(key === 'up' ? 1 : -1, false, now);
        return true;
      case 'previous':
      case 'next': {
        const meters = this.meters();
        if (!this.shown || meters.length < 2) return false;
        const at = meters.indexOf(this.selected);
        this.picked = meters[(at + (key === 'next' ? 1 : meters.length - 1)) % meters.length]!;
        this.touched = now;
        return true;
      }
      case 'mute':
        this.toggleMute(now);
        return true;
    }
  }

  /** Mutes or un-mutes Master (the listening volume in the studio), showing the display. */
  toggleMute(now: number): void {
    const meter = this.muteMeter;
    this.host.setMuted(meter, !this.host.muted()[meter]);
    this.shown = true;
    this.picked = meter;
    this.touched = now;
  }

  /** Changes a meter by `amount` steps (a fraction of one when `precise`); the picked one by default. */
  adjust(amount: number, precise: boolean, now: number, meter?: Meter): void {
    if (!this.shown) this.show(now);
    const target = meter ?? this.selected;
    this.picked = target;
    this.touched = now;
    const result = volumeStep(
      this.steps.get(target) ?? INITIAL_STEP,
      this.host.volume()[target],
      amount,
      precise,
      now,
    );
    this.steps.set(target, result.state);
    this.host.setVolume(target, result.value);
    // Turning a muted volume up ends its mute even when it is already at 100 % and does not move
    // (as in osu!lazer), so the key always does something the user can see.
    if (amount > 0 && (target === 'master' || target === 'listen') && this.host.muted()[target]) {
      this.host.setMuted(target, false);
    }
  }

  /** A turn of the wheel or a touchpad scroll of `deltaY` pixels over the display or with Alt. */
  wheel(deltaY: number, now: number, meter?: Meter): void {
    if (deltaY === 0) return;
    const notch = Math.abs(deltaY) >= NOTCH_PX;
    // Scrolling up (a negative deltaY) turns the volume up.
    this.adjust(notch ? -Math.sign(deltaY) : -deltaY / NOTCH_PX, !notch, now, meter);
  }

  /** The pointer moved `movedUp` pixels up (negative: down) while dragging `meter`. */
  drag(meter: Meter, movedUp: number, now: number): void {
    this.adjust((movedUp * 100) / DRAG_RANGE_PX, true, now, meter);
  }
}
