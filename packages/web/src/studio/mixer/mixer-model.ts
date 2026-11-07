/**
 * What the mixer shows, worked out without any DOM: the fader's law (how a level maps to a place
 * on the fader), the numbers it shows and reads, which game sound clips the stem faders act on,
 * and how a peak maps to the height of a meter.
 */

import type { EditTimeline, GameplayAudioClip } from '@ord/core/edit';

/** The range of a fader, dB; its bottom is "-inf" (the mix treats it as silence). */
export const FADER_RANGE = Object.freeze({ min: -60, max: 12 });

/** `[place on the fader (0 bottom – 1 top), dB]`: straight between the knots, closer together below 0 dB. */
const KNOTS: readonly (readonly [number, number])[] = [
  [0, -60],
  [0.2, -40],
  [0.4, -20],
  [0.58, -10],
  [0.78, 0],
  [1, 12],
];

/** The marks of a tall fader; a short one keeps only 0 and "-inf". */
export const FADER_TICKS: readonly number[] = [12, 6, 0, -6, -12, -20, -40, -60];
export const SHORT_FADER_TICKS: readonly number[] = [0, -60];

/** The place on the fader (0 at the bottom, 1 at the top) of `db`. */
export function dbToPlace(db: number): number {
  const level = Math.min(FADER_RANGE.max, Math.max(FADER_RANGE.min, db));
  for (let i = 1; i < KNOTS.length; i++) {
    const [p0, d0] = KNOTS[i - 1]!;
    const [p1, d1] = KNOTS[i]!;
    if (level <= d1) return p0 + ((p1 - p0) * (level - d0)) / (d1 - d0);
  }
  return 1;
}

/** The level at a place on the fader; the lowest places are "-inf" (-60 dB). */
export function placeToDb(place: number): number {
  const p = Math.min(1, Math.max(0, place));
  if (p < 0.012) return FADER_RANGE.min;
  for (let i = 1; i < KNOTS.length; i++) {
    const [p0, d0] = KNOTS[i - 1]!;
    const [p1, d1] = KNOTS[i]!;
    if (p <= p1) return d0 + ((d1 - d0) * (p - p0)) / (p1 - p0);
  }
  return FADER_RANGE.max;
}

/** A level as the fader's number box shows it: tenths, signed above 0, "-inf" at the bottom. */
export function formatDb(db: number): string {
  if (db <= FADER_RANGE.min) return '-inf';
  return `${db > 0 ? '+' : ''}${db.toFixed(1)}`;
}

/** What was typed into a fader's number box; null when it is no level. A typed level is kept within the range. */
export function parseDb(text: string): number | null {
  const typed = text.trim().toLowerCase().replace('db', '').trim();
  if (typed === '-inf' || typed === '-∞' || typed === 'inf' || typed === '-infinity') {
    return FADER_RANGE.min;
  }
  if (typed === '') return null;
  const value = Number(typed);
  if (!Number.isFinite(value)) return null;
  return Math.min(FADER_RANGE.max, Math.max(FADER_RANGE.min, value));
}

/** The values of a set of clips for one fader: their mean for the cap and their range for the bar. */
export interface Spread {
  readonly value: number;
  readonly min: number;
  readonly max: number;
  /** Not all the same (to within a hundredth of a dB). */
  readonly mixed: boolean;
}

export function spread(values: readonly number[]): Spread {
  if (values.length === 0) return { value: 0, min: 0, max: 0, mixed: false };
  const min = Math.min(...values);
  const max = Math.max(...values);
  const value = values.reduce((sum, entry) => sum + entry, 0) / values.length;
  return { value, min, max, mixed: max - min > 0.01 };
}

/** The game sound clips a track's stem faders act on, and why those. */
export interface StemTargets {
  /** 'selected': clips of the track that are selected; 'all': none are, so every clip of the track. */
  readonly mode: 'selected' | 'all';
  readonly list: readonly GameplayAudioClip[];
  readonly all: readonly GameplayAudioClip[];
}

/** The game sound clips of the audio track `trackId`; empty for a track without any. */
export function gameClips(timeline: Readonly<EditTimeline>, trackId: string): GameplayAudioClip[] {
  const track = timeline.audio.find((entry) => entry.id === trackId);
  return (track?.clips ?? []).filter(
    (clip): clip is GameplayAudioClip => clip.kind === 'gameplayAudio',
  );
}

/** What the stem faders of `trackId` act on: its selected game sound clips, else all of them. */
export function stemTargets(
  timeline: Readonly<EditTimeline>,
  selected: readonly string[],
  trackId: string,
): StemTargets {
  const all = gameClips(timeline, trackId);
  const chosen = all.filter((clip) => selected.includes(clip.id));
  return chosen.length > 0
    ? { mode: 'selected', list: chosen, all }
    : { mode: 'all', list: all, all };
}

/** The line under the stem faders: "2 selected clips (of 3 on A1)" / "all 3 clips on A1". */
export function scopeText(targets: StemTargets, trackName: string): string {
  const count = (n: number): string => `${n} clip${n === 1 ? '' : 's'}`;
  if (targets.mode === 'all') return `all ${count(targets.all.length)} on ${trackName}`;
  const { list, all } = targets;
  return `${list.length} selected ${list.length === 1 ? 'clip' : 'clips'}${
    list.length < all.length ? ` (of ${all.length} on ${trackName})` : ''
  }`;
}

/** The lowest and highest level a meter shows, dBFS. */
export const METER_RANGE = Object.freeze({ min: -60, max: 6 });

/** The height of a meter's bar for a linear `peak` (1 is full scale): 0 at -60 dBFS, 1 at +6. */
export function meterFraction(peak: number): number {
  if (!(peak > 0)) return 0;
  const db = 20 * Math.log10(peak);
  return Math.min(1, Math.max(0, (db - METER_RANGE.min) / (METER_RANGE.max - METER_RANGE.min)));
}

/** How long a meter holds its highest peak before letting it fall, ms. */
export const PEAK_HOLD_MS = 1500;

/** A meter's state: the bar follows the peak up at once and falls, the hold mark stays for a while. */
export class MeterState {
  /** The bar's height (0–1) and the held mark's (0–1). */
  bar = 0;
  hold = 0;
  private heldAt = 0;
  private lastAt = 0;

  /** Moves on to `now` (ms) with the peak heard (linear); null when nothing sounds. */
  update(now: number, peak: number | null): void {
    const target = peak === null ? 0 : meterFraction(peak);
    const elapsed = this.lastAt === 0 ? 0 : Math.max(0, now - this.lastAt);
    this.lastAt = now;
    // Falls about 20 dB per second after a peak.
    const fall = (elapsed / 1000) * (20 / (METER_RANGE.max - METER_RANGE.min));
    this.bar = target >= this.bar ? target : Math.max(target, this.bar - fall);
    if (target >= this.hold) {
      this.hold = target;
      this.heldAt = now;
    } else if (now - this.heldAt > PEAK_HOLD_MS) {
      this.hold = Math.max(target, this.hold - fall);
    }
  }

  /** Zero: the sound stopped. */
  reset(): void {
    this.bar = 0;
    this.hold = 0;
    this.lastAt = 0;
  }
}

/**
 * The factor the master bus multiplies the mix by (what the schedule folds into every cue's
 * gain): a master that normalises leaves the level to the target, except at its lowest setting,
 * which mutes.
 */
export function masterFactor(master: { volumeDb: number; normalize: boolean }): number {
  if (master.normalize && master.volumeDb > FADER_RANGE.min) return 1;
  return master.volumeDb <= FADER_RANGE.min ? 0 : 10 ** (master.volumeDb / 20);
}
