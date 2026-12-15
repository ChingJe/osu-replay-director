/**
 * The loudness normalisation gains of the preview stream: the gain told for each project's sound,
 * how loud a project's sound is next to the one it replaced, which gain the output is at and ramps
 * to, and the gains of the sounds that are on their way out. The stream decides when a project's
 * sound starts to play and what is written where; this decides what gain goes with it.
 */

import { OutgoingGains } from './preview-stream-parts.ts';

/**
 * The length of the ramp to a new normalisation gain, in frames: 100 ms. Every change of the gain
 * (a new target, the measure of an edited mix, the measure replacing a guess) takes this long, so
 * that none is heard as a step, yet a gain that follows an edit of the mix is not still on its
 * way long after the edit's sound has come (a ramp of 300 ms left a louder mix at the old gain
 * for that long).
 */
export const NORM_RAMP_FRAMES = 4800;

/** How many projects' gains are kept. */
const GAINS_KEPT = 16;
/** How many projects' levels relative to the one before are kept. */
const LEVELS_KEPT = 64;
/** The most a level ratio lowers a gain by, 40 dB: a ratio is an estimate, and a silent preview until a measure is worse. */
const LEVEL_MAX_RATIO = 100;

/** What the gains need to know of the stream they are for. */
export interface GainHost {
  /** Whether the stream plays (moves on) or is paused. */
  isPlaying(): boolean;
  /** The loudness the output is at (0–1), moving toward 1 while playing and 0 while paused. */
  loudness(): number;
  /** The project of the sound at the read position; null when no run is written there. */
  mixAtRead(): number | null;
  /** Calls `visit` with the project of every run and of every crossing's new sound that is written and not pruned yet. */
  writtenMixes(visit: (mix: number) => void): void;
  /** Whether the ring or a crossing still holds frames of the project `mix` that are not played. */
  hasFramesToPlay(mix: number): boolean;
}

export class StreamGains {
  /** The gains of the sounds that gave way to the next one and have frames left to play. */
  private readonly outgoing = new OutgoingGains();
  /** Whether the gain `chooseGain` last gave was held down by a ceiling. */
  private bound = false;
  /** The loudness normalisation's gain the output is at, and the one it ramps to (1: none). */
  private normNow = 1;
  private normTarget = 1;
  private normStep = 1;
  /** The gains told for each project's sound, by `mix`, the latest kept. */
  private readonly gains = new Map<number, { gain: number; measured: boolean }>();
  /** The project whose sound is being played (the one whose gain the output is on its way to); null before any. */
  private heard: number | null = null;
  /**
   * How loud the sound of a project is next to the sound it replaced when it was spliced in (the
   * ratio of their RMS over the frames both hold), by project. Chained, they say how loud a mix
   * is next to one whose gain is known, before its own is.
   */
  private readonly levels = new Map<number, { parent: number; ratio: number }>();
  /** Whether the mix is normalised: the limiter's knee depends on it. */
  private limiting = true;

  private readonly host: GainHost;

  constructor(host: GainHost) {
    this.host = host;
  }

  /**
   * Multiplies the sound of the project `mix` by `gain`: the loudness normalisation the export
   * applies to its mix, known once the whole mix is measured. The sound of another project is not
   * multiplied by it, whenever that is heard: an edit changes the mix, and a gain measured for one
   * mix would turn the next one too loud or too quiet. So a gain for a project whose sound is not
   * being played waits for its join (the output takes it at once with the sound, as the join
   * finds it, whatever is told in between); while it is, or while nothing is heard (paused and
   * ramped out), the output ramps to it (at once while nothing is heard, so that playing starts
   * at the right level).
   *
   * A gain that was not `measured` for that project (a guess made of the song, the measure of an
   * earlier project) is taken only up to the gain the output is at while sound is heard: it may be
   * too high for this mix, and a burst is worse than a mix a little too quiet for a moment.
   *
   * `mix` null: the gain is for all sound, now (the normalisation is off, or no project is known
   * yet). `normalizing` is whether the mix is normalised at all: it sets where the output limiter
   * starts.
   */
  setNormalization(
    gain: number,
    normalizing = true,
    mix: number | null = null,
    measured = true,
  ): void {
    // A gain that is not a positive number would silence the output or poison it.
    if (!Number.isFinite(gain) || gain <= 0) return;
    this.limiting = normalizing;
    if (mix === null) {
      this.gains.clear();
      this.levels.clear();
      this.rampOrSet(gain);
      this.outgoing.retarget(gain, this.silent ? 1 : NORM_RAMP_FRAMES);
      return;
    }
    const entry = { gain, measured };
    this.gains.delete(mix);
    this.gains.set(mix, entry);
    this.evict(this.gains, GAINS_KEPT, mix);
    // The sound of that project is playing, or nothing is: the output goes to it now. (What is
    // heard decides, not the label at the read position: a label there whose project has not
    // joined yet would give its gain to the sound that is still going out.)
    const now = this.heard ?? this.host.mixAtRead();
    if (now === null || now === mix) {
      const chosen = this.chooseGain(entry, mix, this.heard);
      if (!Number.isNaN(chosen)) {
        const quarter = Math.max(1, Math.round(NORM_RAMP_FRAMES / 4));
        this.rampOrSet(chosen, this.bound ? quarter : NORM_RAMP_FRAMES);
      }
    }
  }

  /**
   * Notes that the sound of project `mix` is `ratio` (RMS) as loud as the sound of project
   * `parent` it replaced.
   */
  noteLevel(mix: number, parent: number, ratio: number): void {
    this.levels.delete(mix);
    this.levels.set(mix, {
      parent,
      ratio: Math.min(LEVEL_MAX_RATIO, Math.max(1 / LEVEL_MAX_RATIO, ratio)),
    });
    this.evict(this.levels, LEVELS_KEPT);
  }

  /** Whether nothing is heard: paused and ramped out. */
  private get silent(): boolean {
    return !this.host.isPlaying() && this.host.loudness() <= 0;
  }

  /**
   * Drops the oldest entries of `map` beyond `limit`, but not those of a project whose sound is
   * written and not played yet or is being played (its join must find its entry), nor `keep`, the
   * entry just set (its sound is not written yet).
   */
  private evict(map: Map<number, unknown>, limit: number, keep: number | null = null): void {
    if (map.size <= limit) return;
    const needed = this.neededMixes();
    for (const key of map.keys()) {
      if (map.size <= limit) return;
      if (!needed.has(key) && key !== keep) map.delete(key);
    }
  }

  /**
   * The projects whose entries must stay: the one heard, those written and not played, the
   * ancestors on the level chains of those, and the project a chain ends at with a measured gain.
   */
  private neededMixes(): Set<number | null> {
    const needed = new Set<number | null>([this.heard]);
    this.host.writtenMixes((mix) => needed.add(mix));
    for (const mix of [...needed]) {
      let at = mix;
      for (let step = 0; step < LEVELS_KEPT && at !== null; step++) {
        const link = this.levels.get(at);
        if (link === undefined) break;
        at = link.parent;
        needed.add(at);
        if (this.gains.get(at)?.measured === true) break;
      }
    }
    return needed;
  }

  /**
   * The gain the sound of `mix` can be at, judged by how loud it is next to a sound whose gain is
   * known: the chain of level ratios (`levels`) up to a project with a measured gain, or to the
   * one heard before (`before`, at the gain the output is going to). Infinity when the chain
   * leads to neither. It is a ceiling: a ratio that is too low lowers the gain too little, one that
   * is too high lowers it more, and the sound is never made louder by it.
   */
  private levelCeiling(mix: number, before: number | null): number {
    let ratio = 1;
    let at = mix;
    for (let step = 0; step < LEVELS_KEPT; step++) {
      const link = this.levels.get(at);
      if (link === undefined) return Number.POSITIVE_INFINITY;
      ratio *= link.ratio;
      at = link.parent;
      const known = this.gains.get(at);
      if (known?.measured === true) return known.gain / Math.min(ratio, LEVEL_MAX_RATIO);
      if (at === before) return this.normTarget / Math.min(ratio, LEVEL_MAX_RATIO);
    }
    return Number.POSITIVE_INFINITY;
  }

  /**
   * The gain the sound of `mix` is given when it starts to play (`entry`: what was told for it;
   * `before`: the project heard until then); NaN when the output stays where it is. A gain that
   * was not measured for its project, while sound is heard, is taken only if it is no higher than
   * the gain the output is at and is going to (during a ramp up the second is the higher, and the
   * first is what is heard), and no higher than the ceiling the level of the sound next to the one
   * it replaces sets: an edit that makes the sound 20 dB louder must not be heard at the gain of
   * the quieter sound until its own measure comes. It never raises the level, so a measure that
   * then fails leaves the sound quieter than it should be until the next gain is told. It changes
   * nothing but `bound`, which says whether a ceiling held the gain down.
   */
  private chooseGain(
    entry: { gain: number; measured: boolean } | null,
    mix: number,
    before: number | null,
  ): number {
    const audible = this.host.isPlaying() || this.host.loudness() > 0;
    const ceiling = this.levelCeiling(mix, before);
    this.bound = false;
    if (entry === null) {
      // No gain was told for this sound: the output stays where it is, or lower for its level.
      const gain = Math.min(this.normTarget, ceiling);
      if (gain >= this.normTarget) return Number.NaN;
      this.bound = true;
      return gain;
    }
    if (entry.measured) return entry.gain;
    // While nothing is heard the gain is taken as told, but not above the ceiling: an edit made
    // while paused must not start to play at the gain of the sound it replaced.
    const others = audible ? Math.min(entry.gain, this.normNow, this.normTarget) : entry.gain;
    this.bound = ceiling < others;
    return Math.min(others, ceiling);
  }

  /** The output goes to `gain` over `frames`, or at once while nothing is heard. */
  private rampOrSet(gain: number, frames: number = NORM_RAMP_FRAMES): void {
    if (this.silent) {
      this.normNow = gain;
      this.normTarget = gain;
      this.normStep = 1;
      return;
    }
    this.rampTo(gain, frames);
  }

  /**
   * The sound of the project `mix` starts to play: its gain, if one was told, is the output's
   * from this frame on, at once. The sound before it either ended (a seek brought it from
   * silence, or it cut in) or is going out of a crossing, where it keeps the gain it had
   * (`outgoing`). So neither is multiplied by the other's gain, and the new sound is never
   * played at the old gain while the gain ramps. Returns whether a sound was heard before this
   * one (also when it is of the same project).
   */
  joinMix(mix: number): boolean {
    const before = this.heard;
    this.outgoing.remove(mix);
    this.outgoing.prune(this.host.hasFramesToPlay);
    if (before !== null && before !== mix) {
      this.outgoing.set(before, this.normNow, this.normTarget, this.normStep);
    }
    this.heard = mix;
    const crossed = before !== null;
    const gain = this.chooseGain(this.gains.get(mix) ?? null, mix, before);
    if (Number.isNaN(gain)) return crossed;
    this.normNow = gain;
    this.normTarget = gain;
    this.normStep = 1;
    return crossed;
  }

  /**
   * The gain a frame of the sound of the project `mix` is played at: the output's while that
   * project is heard, its own while it is on its way out. A project that was never heard has no
   * ring frame that plays, and a project whose gain was forgotten (more sounds on their way out
   * at once than are kept) is played silent: anything else could be louder than it should be.
   */
  mixGain(mix: number | null): number {
    if (mix === null || mix === this.heard) return this.normNow;
    const own = this.outgoing.gainOf(mix);
    return Number.isNaN(own) ? 0 : own;
  }

  private rampTo(gain: number, frames: number = NORM_RAMP_FRAMES): void {
    this.normTarget = gain;
    this.normStep = (gain / this.normNow) ** (1 / frames);
  }

  get norm(): number {
    return this.normNow;
  }

  get heardMix(): number | null {
    return this.heard;
  }

  get normalizing(): boolean {
    return this.limiting;
  }

  /** Moves the output's gain and the gains of the sounds on their way out on by a frame. */
  advance(): void {
    if (this.normNow !== this.normTarget) {
      this.normNow *= this.normStep;
      if (this.normStep > 1 ? this.normNow >= this.normTarget : this.normNow <= this.normTarget) {
        this.normNow = this.normTarget;
      }
    }
    this.outgoing.advance();
  }

  /** The stream forgets its sound: the sound that comes next joins afresh, and the gain told for its project is taken then. */
  reset(): void {
    this.outgoing.clear();
    this.heard = null;
  }
}
