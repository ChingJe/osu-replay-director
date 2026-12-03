/**
 * What the mixer shows, worked out without any DOM: the fader's law (how a level maps to a place
 * on the fader), the numbers it shows and reads, which game sound clips the stem faders act on,
 * and how a peak maps to the height of a meter.
 */

import type { EditTimeline, GameplayAudioClip } from '@ord/core/edit';
import type { LoudnessReading } from '../preview/loudness-status.ts';

/** How a fader maps levels to places: its range, the law between them and the marks it draws. */
export interface FaderScale {
  readonly min: number;
  readonly max: number;
  /** `[place on the fader (0 bottom – 1 top), dB]`: straight between the knots, closer together below 0 dB. */
  readonly knots: readonly (readonly [number, number])[];
  /** The marks of a tall fader; a short or narrow one keeps `shortTicks`. */
  readonly ticks: readonly number[];
  readonly shortTicks: readonly number[];
}

/** The scale of a track's and the master's fader: -60 ("-inf", the mix treats it as silence) to +12 dB. */
export const TRACK_SCALE: FaderScale = {
  min: -60,
  max: 12,
  knots: [
    [0, -60],
    [0.2, -40],
    [0.4, -20],
    [0.58, -10],
    [0.78, 0],
    [1, 12],
  ],
  ticks: [12, 6, 0, -6, -12, -20, -40, -60],
  shortTicks: [0, -60],
};

/** The scale of a stem fader: a clip's stems go from -60 to +24 dB, as far as the edits allow. */
export const STEM_SCALE: FaderScale = {
  min: -60,
  max: 24,
  knots: [
    [0, -60],
    [0.2, -40],
    [0.4, -20],
    [0.55, -10],
    [0.7, 0],
    [0.85, 12],
    [1, 24],
  ],
  ticks: [24, 12, 0, -20, -40, -60],
  shortTicks: [0, -60],
};

/** The place on the fader (0 at the bottom, 1 at the top) of `db`. */
export function dbToPlace(db: number, scale: FaderScale = TRACK_SCALE): number {
  const level = Math.min(scale.max, Math.max(scale.min, db));
  const { knots } = scale;
  for (let i = 1; i < knots.length; i++) {
    const [p0, d0] = knots[i - 1]!;
    const [p1, d1] = knots[i]!;
    if (level <= d1) return p0 + ((p1 - p0) * (level - d0)) / (d1 - d0);
  }
  return 1;
}

/** The level at a place on the fader; the lowest places are "-inf" (the scale's minimum). */
export function placeToDb(place: number, scale: FaderScale = TRACK_SCALE): number {
  const p = Math.min(1, Math.max(0, place));
  if (p < 0.012) return scale.min;
  const { knots } = scale;
  for (let i = 1; i < knots.length; i++) {
    const [p0, d0] = knots[i - 1]!;
    const [p1, d1] = knots[i]!;
    if (p <= p1) return d0 + ((d1 - d0) * (p - p0)) / (p1 - p0);
  }
  return scale.max;
}

/** A level as the fader's number box shows it: tenths, signed above 0, "-inf" at the bottom. */
export function formatDb(db: number): string {
  if (db <= TRACK_SCALE.min) return '-inf';
  // A level that rounds to zero is "0.0", never "-0.0".
  const tenths = Math.round(db * 10) / 10 + 0;
  return `${tenths > 0 ? '+' : ''}${tenths.toFixed(1)}`;
}

/**
 * What the Loudness section says under its controls. The measure is of the whole video; an
 * export of a marked range measures that range on its own, so its gain can differ.
 */
export function loudnessHint(normalize: boolean): string {
  return normalize
    ? 'The final mix is brought to the target when the video is exported. The measure is of the whole video; an In to Out export is measured on its own.'
    : 'Off: the video keeps the level you mixed.';
}

/**
 * Whether "Analyze now" can be pressed: the mix is normalised, there is a preview to measure it
 * with, and it is not being measured just now (a failed measure can be tried again).
 */
export function analyzeEnabled(normalize: boolean, reading: LoudnessReading): boolean {
  return normalize && reading.state !== 'measuring' && reading.state !== 'unavailable';
}

/**
 * The Loudness section's line for `reading`: "Measuring…", or the loudness of the whole mix and
 * the gain that takes it to the target ("Measured -17.3 LUFS · +3.3 dB"). When the peak ceiling
 * holds the gain back, it adds the level actually reached ("… · +1.2 dB → -16.1 LUFS (peak-limited)").
 */
export function loudnessText(reading: LoudnessReading): string {
  switch (reading.state) {
    case 'none':
      return 'Measured when you export';
    case 'unavailable':
      return 'No sound output to measure with; measured when you export';
    case 'measuring':
      return reading.progress === null
        ? 'Measuring…'
        : `Measuring… ${Math.min(99, Math.floor(reading.progress * 100))} %`;
    case 'failed':
      return 'Could not be measured; measured when you export';
    case 'measured': {
      const gain = formatDb(reading.gainDb);
      if (!Number.isFinite(reading.lufs)) return `Measured silence · ${gain} dB`;
      const line = `Measured ${reading.lufs.toFixed(1)} LUFS · ${gain} dB`;
      return reading.limited
        ? `${line} → ${reading.reachedLufs.toFixed(1)} LUFS (peak-limited)`
        : line;
    }
  }
}

/** What was typed into a fader's number box; null when it is no level. A typed level is kept within the range. */
export function parseDb(text: string, scale: FaderScale = TRACK_SCALE): number | null {
  const typed = text.trim().toLowerCase().replace('db', '').trim();
  if (typed === '-inf' || typed === '-∞' || typed === 'inf' || typed === '-infinity') {
    return scale.min;
  }
  if (typed === '') return null;
  const value = Number(typed);
  if (!Number.isFinite(value)) return null;
  return Math.min(scale.max, Math.max(scale.min, value));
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

/**
 * The level and mode of a step of `step` dB on a fader showing `spread`: values that differ all
 * move by the step (`alt`: the caller offsets each from its own value, so the differences stay);
 * one value is set to the stepped level, within the scale.
 */
export function nudgeOf(
  spread: Spread,
  step: number,
  scale: FaderScale,
): { db: number; alt: boolean } {
  if (spread.mixed) return { db: spread.value + step, alt: true };
  const level = Math.round((spread.value + step) * 10) / 10;
  return { db: Math.min(scale.max, Math.max(scale.min, level)), alt: false };
}

/** How far a key moves a focused fader, dB: the up and down arrows by half a dB; no other key. */
export function faderKeyStep(key: string): number | null {
  if (key === 'ArrowUp') return 0.5;
  if (key === 'ArrowDown') return -0.5;
  return null;
}

/**
 * The stem edit of a fader gesture that reached `db`: an Alt gesture (or a nudge of mixed values)
 * moves every clip by how far the fader moved from `base`, which keeps the differences between
 * them; otherwise every clip is set to `db`.
 */
export function stemChange(
  db: number,
  gesture: { alt: boolean; base: number },
): { mode: 'set' | 'offset'; value: number } {
  return gesture.alt
    ? { mode: 'offset', value: Math.round((db - gesture.base) * 10) / 10 }
    : { mode: 'set', value: db };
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

/**
 * What the stem faders of `trackId` act on: the game sound clips of that track that are selected,
 * or, when none of them is, every game sound clip of the track.
 */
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
const METER_RANGE = Object.freeze({ min: -60, max: 6 });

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
