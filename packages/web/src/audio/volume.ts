/**
 * The user's volume: a master volume over everything, and the music's and the effects'
 * (the hit sounds') under it, each in percent. The gain a sound plays at is the product of
 * the volumes on its way out: master x music for the music, master x effects x the
 * beatmap's own sample volume for a hit sound.
 *
 * The studio has one volume of its own, `listen`: how loud its preview plays, whatever the
 * player's three are. It changes what is heard only, never what a video is mixed to.
 */

import { clampVolume } from './context.ts';
import type { GainNodeLike } from './context.ts';

export interface VolumeSettings {
  /** Percent, 0-100. */
  readonly master: number;
  readonly music: number;
  readonly effects: number;
  /** The studio's listening volume (percent, 0-100). */
  readonly listen: number;
}

/** The volumes of the player's popover and settings: all but the studio's. */
export type VolumeChannel = Exclude<keyof VolumeSettings, 'listen'>;

export const VOLUME_CHANNELS: readonly VolumeChannel[] = ['master', 'music', 'effects'];

/** Full volume is far too loud next to other applications: half, with the parts a little under. */
export const DEFAULT_VOLUME: VolumeSettings = Object.freeze({
  master: 50,
  music: 80,
  effects: 80,
  listen: 80,
});

/** A volume in percent, as stored: a whole number 0-100; anything else that is not a number is null. */
export function normalizePercent(value: unknown): number | null {
  if (typeof value !== 'number' || Number.isNaN(value)) return null;
  return Math.round(Math.min(100, Math.max(0, value)));
}

/** The gain (0..1) of a volume in percent. */
export function volumeGain(percent: number): number {
  return clampVolume(percent / 100);
}

/** Where each volume applies: the node everything goes through, the music and the effects. */
export interface VolumeTargets {
  readonly master: GainNodeLike;
  readonly music: { setVolume(gain: number): void };
  /** Null while the playback's effects are not loaded. */
  readonly effects: { setVolume(gain: number): void } | null;
}

/** Sets every volume of `volume` on its target. */
export function applyVolume(volume: VolumeSettings, targets: VolumeTargets): void {
  targets.master.gain.value = volumeGain(volume.master);
  targets.music.setVolume(volumeGain(volume.music));
  targets.effects?.setVolume(volumeGain(volume.effects));
}

/** The volumes the user can mute for the run of the application: not stored. */
export interface VolumeMutes {
  master: boolean;
  listen: boolean;
}

/** `volume` as it sounds: a muted master (or listening volume) is 0. */
export function audibleVolume(
  volume: VolumeSettings,
  mutes: Readonly<VolumeMutes>,
): VolumeSettings {
  if (!mutes.master && !mutes.listen) return volume;
  return {
    ...volume,
    master: mutes.master ? 0 : volume.master,
    listen: mutes.listen ? 0 : volume.listen,
  };
}
