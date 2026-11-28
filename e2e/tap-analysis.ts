// Reads the recording of the preview's real output (`__ordTestPreview.tap`): where the level of
// the sound jumps above the sound around it, for the tests that look for a pop.

/** What `__ordTestPreview.tap.stop()` gives. */
export interface Recording {
  first: number;
  rms: number[];
  finalFirst: number;
  finalRms: number[];
  finalPeak: number[];
  peak: number[];
  norms: [number, number][];
  events: { label: string; frame: number }[];
}

/** A 10 ms block whose level is above the sound around it. */
export interface Bump {
  /** Seconds from the start of the recording. */
  readonly at: number;
  /** dB above the louder of the two sides. */
  readonly excess: number;
  /** The block's RMS, dBFS. */
  readonly level: number;
}

const RATE = 48_000;

const db = (linear: number): number => 20 * Math.log10(Math.max(linear, 1e-9));

/**
 * The blocks whose RMS is above the same moment of the beat before it and of the beat after it
 * by more than `threshold` dB (`beat` blocks apart: the map's hit sounds come on the beat, so a
 * block is compared with blocks that have the same hits in them; a side that is silent or not
 * recorded is left out, and a block with neither side is skipped). Neighbouring blocks of one
 * bump are reported as the highest of them.
 */
export function bumps(rec: Recording, threshold: number, beat: number): Bump[] {
  const levels = rec.rms.map(db);
  const found: Bump[] = [];
  for (let i = 0; i < levels.length; i++) {
    const sides = [levels[i - beat], levels[i + beat]].filter(
      (level): level is number => level !== undefined && level > -60,
    );
    if (sides.length === 0) continue;
    const excess = levels[i]! - Math.max(...sides);
    if (excess > threshold) found.push({ at: i / 100, excess, level: levels[i]! });
  }
  const merged: Bump[] = [];
  for (const bump of found) {
    const last = merged.at(-1);
    if (last !== undefined && bump.at - last.at < 0.3) {
      if (bump.excess > last.excess) merged[merged.length - 1] = bump;
    } else merged.push(bump);
  }
  return merged;
}

/** Seconds from the start of the recording of each event. */
export function eventTimes(rec: Recording): { label: string; at: number }[] {
  return rec.events.map((event) => ({
    label: event.label,
    at: (event.frame - rec.first) / RATE,
  }));
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}

/** The first block that is louder than silence, which two recordings of the same play are lined up by. */
function firstSound(rec: Recording): number {
  const at = rec.rms.findIndex((rms) => db(rms) > -50);
  return Math.max(0, at);
}

/**
 * Where a recording is louder than another of the same play, lined up by where the sound starts,
 * by more than it is louder than it in the 0.5 s around: the places where something that is not
 * a change of level (a fader step, a gain) added sound. The difference is taken of 30 ms
 * levels, in dB.
 */
export function addedSound(control: Recording, test: Recording, threshold: number): Bump[] {
  const a = firstSound(control);
  const b = firstSound(test);
  const count = Math.min(control.rms.length - a, test.rms.length - b) - 2;
  const smooth = (rec: Recording, from: number, i: number): number =>
    db(
      Math.sqrt(
        (rec.rms[from + i]! ** 2 + rec.rms[from + i + 1]! ** 2 + rec.rms[from + i + 2]! ** 2) / 3,
      ),
    );
  const diff: number[] = [];
  for (let i = 0; i < count; i++) diff.push(smooth(test, b, i) - smooth(control, a, i));
  const found: Bump[] = [];
  for (let i = 50; i < count - 50; i++) {
    const excess = diff[i]! - median(diff.slice(i - 50, i + 50));
    if (excess > threshold) found.push({ at: i / 100, excess, level: smooth(test, b, i) });
  }
  const merged: Bump[] = [];
  for (const bump of found) {
    const last = merged.at(-1);
    if (last !== undefined && bump.at - last.at < 0.3) {
      if (bump.excess > last.excess) merged[merged.length - 1] = bump;
    } else merged.push(bump);
  }
  return merged;
}
