/**
 * The one place the volumes are changed from and followed: the volume display, the player's
 * popover, the settings and the studio's listening control all go through it, so that a change
 * made in one shows in the others at once.
 *
 * The page's owner (`main.ts`) holds the prefs and the screens; it installs a host that keeps
 * a new set of volumes and hands it to the screen shown. This module adds the mutes (kept for the
 * run of the application, not stored, as a master mute is in lazer), the list of those who follow
 * changes, and whether the volume display is for the studio's listening volume or for the three
 * of the player.
 */

import { DEFAULT_VOLUME, applyVolume, audibleVolume, normalizePercent } from './volume.ts';
import type { VolumeMutes, VolumeSettings, VolumeTargets } from './volume.ts';

/** What the page's owner does for the volumes. */
export interface VolumeHost {
  /** The volumes now. */
  volume(): VolumeSettings;
  /** Keeps `next` as the volumes and shows it on the screen. Does not call `volumeChanged`. */
  apply(next: VolumeSettings): void;
}

/** The volume that has a mute: all but the music and the effects. */
export type MutableChannel = keyof VolumeMutes;

let host: VolumeHost | null = null;
const mutes: VolumeMutes = { master: false, listen: false };
let studioOpen = false;
const followers = new Set<() => void>();

/** Sets who keeps the volumes (done once by the page). */
export function setVolumeHost(next: VolumeHost | null): void {
  host = next;
}

/** The volumes now. */
export function currentVolume(): VolumeSettings {
  return host?.volume() ?? DEFAULT_VOLUME;
}

/** The mutes now (a copy). */
export function currentMutes(): Readonly<VolumeMutes> {
  return { ...mutes };
}

/** Sets `volume` on `targets` as it sounds now: a muted master is 0. */
export function applyAudibleVolume(volume: VolumeSettings, targets: VolumeTargets): void {
  applyVolume(audibleVolume(volume, mutes), targets);
}

/**
 * Calls `follower` after every change of a volume or a mute, until `signal` aborts. Returns the
 * function that stops it.
 */
export function followVolume(follower: () => void, signal?: AbortSignal): () => void {
  followers.add(follower);
  const stop = (): void => void followers.delete(follower);
  signal?.addEventListener('abort', stop, { once: true });
  return stop;
}

/** Tells every follower that the volumes or the mutes are not what they were. */
export function volumeChanged(): void {
  for (const follower of [...followers]) follower();
}

/**
 * Notes that the volumes went from `before` to `after` (whoever changed them) and tells the
 * followers: raising a muted volume ends its mute. The caller has kept the prefs.
 */
export function noteVolume(before: VolumeSettings, after: VolumeSettings): void {
  for (const channel of ['master', 'listen'] as const) {
    if (mutes[channel] && after[channel] > before[channel]) mutes[channel] = false;
  }
  volumeChanged();
}

/** Sets one volume, in percent (rounded and kept within 0-100), and shows it everywhere. */
export function setVolume(channel: keyof VolumeSettings, percent: number): void {
  if (host === null) return;
  const before = host.volume();
  const value = normalizePercent(percent) ?? before[channel];
  const after = { ...before, [channel]: value };
  host.apply(after);
  noteVolume(before, after);
}

/** Mutes or un-mutes `channel`. */
export function setMuted(channel: MutableChannel, muted: boolean): void {
  if (mutes[channel] === muted) return;
  mutes[channel] = muted;
  volumeChanged();
}

/** Whether the studio is open: its listening volume is then the only one the display shows. */
export function setStudioOpen(open: boolean): void {
  if (studioOpen === open) return;
  studioOpen = open;
  volumeChanged();
}

export function isStudioOpen(): boolean {
  return studioOpen;
}
