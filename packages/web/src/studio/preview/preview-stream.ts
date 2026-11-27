/**
 * The sound the studio's preview plays, as a stream the audio thread reads: stereo frames at the
 * mix's rate that a worker mixes ahead of the playhead (`MixFeeder`) and hands over in chunks. It is
 * pure (no audio API), so the audio worklet runs it and the tests read what it would play.
 *
 * Every chunk says which video frame its first sample is, so the stream knows where in the video
 * it is playing (the picture follows this) wherever the sound jumps to. How a chunk joins the
 * sound already there depends on why it came, and every join is short and without a click:
 * - `append`: it goes on where the sound ends.
 * - `seek`: the playhead moved. What has not played yet ramps out over `SEAM_FRAMES`, and the new
 *   sound ramps in after it.
 * - `splice`: an edit changed the sound from video frame `video` on. The old sound and the new one
 *   cross over `SEAM_FRAMES` in a straight line from there (they are nearly the same sound, so
 *   the crossing keeps its loudness); the sound before it is not touched.
 * - `loop`: the playhead goes back to the start of a loop. The tail the old sound has past the
 *   loop's end and the start of the new one cross over in equal power (they are different sound).
 *
 * Pausing and playing again ramp the sound over the same length. When the stream has nothing to
 * play while it should, it plays silence and does not move on (`starved`).
 */

/** The mix's sample rate (the audio schedule and `MixRenderer` work at it). */
export const PREVIEW_RATE = 48_000;
/** The length of every join and ramp, in frames: 10 ms. */
export const SEAM_FRAMES = 480;

/**
 * The length of the ramp to a new normalisation gain, in frames: 100 ms. Every change of the gain
 * (a new target, the measure of an edited mix, the measure replacing a guess) takes this long, so
 * that none is heard as a step, yet a gain that follows an edit of the mix is not still on its
 * way long after the edit's sound has come (a ramp of 300 ms left a louder mix at the old gain
 * for that long).
 */
export const NORM_RAMP_FRAMES = 4800;

/** How many stretches of the ring with their gains in them (and projects waiting to join them) are kept. */
const SPANS_KEPT = 16;

/** How many projects' gains the stream keeps. */
const GAINS_KEPT = 16;
/** How many projects' levels relative to the one before are kept. */
const LEVELS_KEPT = 64;
/**
 * The frames of an edit's sound and of the sound it replaces that are compared for their level
 * (at most 200 ms), and the fewest that are (40 ms): a shorter stretch says too little.
 */
const LEVEL_FRAMES = 9600;
const LEVEL_MIN_FRAMES = 1920;
/** The mean square under which a stretch is taken for silence (-80 dBFS): its level says nothing. */
const LEVEL_FLOOR = 1e-8;
/** The most a level ratio lowers a gain by, 40 dB: a ratio is an estimate, and a silent preview until a measure is worse. */
const LEVEL_MAX_RATIO = 100;

/**
 * Where the output limiter starts to turn the sound down while the mix is normalised: -1 dBFS,
 * the peak ceiling the export normalises to. The curve leaves the knee with the slope of 1, so a
 * sample a float above the ceiling comes out as it went in. A mix the export finished stays at or
 * below it, so the limiter leaves every sound that is at the export's level alone, sample for
 * sample.
 */
const LIMIT_KNEE = 10 ** (-1 / 20);
/** What is left above the knee for the limiter's curve to fall into: the output stays below full scale. */
const LIMIT_ROOM = 1 - LIMIT_KNEE;

/**
 * The sound after the master bus's last stage. While the mix is normalised: unchanged up to
 * `LIMIT_KNEE`, and above it bent smoothly (a tangent curve that starts at the slope of 1) toward
 * full scale, which it does not go over. Not normalised (`normalizing` false): the export writes
 * the mix as it is, peaks between -1 dBFS and full scale included, so nothing below full scale is
 * touched and only what goes over it is held at it. The preview mixes with faders and a gain that
 * can take a sound over full scale (a fader moved up, a gain not yet corrected), and the output
 * must not clip then.
 */
export function limit(sample: number, normalizing = true): number {
  const level = Math.abs(sample);
  if (!normalizing) return level <= 1 ? sample : Math.sign(sample);
  if (level <= LIMIT_KNEE) return sample;
  const bent = LIMIT_KNEE + LIMIT_ROOM * Math.tanh((level - LIMIT_KNEE) / LIMIT_ROOM);
  return sample < 0 ? -bent : bent;
}

/** How a chunk joins the sound already in the stream. */
export type JoinMode = 'append' | 'seek' | 'splice' | 'loop';

/** Mixed sound handed to the stream. */
export interface Chunk {
  /** Which mixing of the sound it is from (told back by `gen`, so the page sees a seek arrive). */
  readonly gen: number;
  /** Which project it is the sound of (`FeedStart.mix`): the gain measured for a project is for its sound only. */
  readonly mix: number;
  /** The video frame (at `PREVIEW_RATE`) of its first sample. */
  readonly video: number;
  readonly left: Float32Array;
  readonly right: Float32Array;
  readonly mode: JoinMode;
}

/** Where a run of the stream's frames is in the video. */
interface Label {
  /** The stream index of the run's first frame. */
  readonly stream: number;
  /** The video frame of it. */
  readonly video: number;
  readonly gen: number;
  readonly mix: number;
}

/** The gains of a crossing at `k` of `length` frames: the old sound's and the new one's. */
function crossing(k: number, length: number, power: boolean): [number, number] {
  const u = (k + 0.5) / length;
  return power ? [Math.cos((u * Math.PI) / 2), Math.sin((u * Math.PI) / 2)] : [1 - u, u];
}

/**
 * The new sound of a crossing, kept apart from the old sound (which stays in the ring, already
 * faded out), so that each side is multiplied by its own normalisation gain while they cross.
 */
interface Fade {
  /** The stream index of its first frame, and its length. */
  readonly start: number;
  readonly length: number;
  /** The project whose sound it is. */
  readonly mix: number;
  /**
   * The gain the old sound is at while they cross, null until the join of `mix` fixes it (the
   * output's gain is used until then); it goes on to the target the output's gain was ramping to
   * at the join, at the same step, so that a ramp in progress is not frozen.
   */
  oldNorm: number | null;
  oldTarget: number;
  oldStep: number;
}

export class PreviewStream {
  private readonly fadeLeft = new Float32Array(SEAM_FRAMES);
  private readonly fadeRight = new Float32Array(SEAM_FRAMES);
  private fade: Fade | null = null;
  /**
   * Stretches of the ring whose frames already have their gains in them (a crossing that was
   * folded in, or written while one was there): `read` plays them as they are. They are few and
   * short (a crossing is `SEAM_FRAMES` long).
   */
  private spans: { start: number; end: number }[] = [];
  /**
   * The gain that is in the frames of such a stretch for the sound of a project whose join has
   * not come yet: its join takes the output's gain from it, and goes on to the gain it gives.
   */
  private readonly crossedMix = new Map<number, number>();
  /** Whether the last `read` played frames of a crossing (one whose sides have gains of their own). */
  private crossedNow = false;
  private readonly left: Float32Array;
  private readonly right: Float32Array;
  private readonly capacity: number;
  /** Frames read and written since the start (the ring's index is the remainder). */
  private readIndex = 0;
  private writeIndex = 0;
  private labels: Label[] = [];
  /** The loudness the output is at (0–1), moving toward 1 while playing and 0 while paused. */
  private gain = 0;
  private playing = false;
  private starving = false;
  /** No more sound is coming: the video's sound ended. */
  private finished = false;
  /** How long the sound takes from the stream to the speakers, in frames. */
  private latency = 0;
  /** The loudness normalisation's gain the output is at, and the one it ramps to (1: none). */
  private norm = 1;
  private normTarget = 1;
  private normStep = 0;
  /** The gains told for each project's sound, by `mix`, the latest kept. */
  private readonly gains = new Map<number, { gain: number; measured: boolean }>();
  /** The project whose sound is being played (the one whose gain the output is on its way to); null before any. */
  private heardMix: number | null = null;
  /**
   * How loud the sound of a project is next to the sound it replaced when it was spliced in (the
   * ratio of their RMS over the frames both hold), by project. Chained, they say how loud a mix
   * is next to one whose gain is known, before its own is.
   */
  private readonly levels = new Map<number, { parent: number; ratio: number }>();
  /** Whether the mix is normalised: the limiter's knee depends on it. */
  private normalizing = true;
  /** Frames of the stream's data that were dropped for want of room. */
  overflow = 0;

  constructor(capacityFrames: number = 1 << 17) {
    this.capacity = capacityFrames;
    this.left = new Float32Array(capacityFrames);
    this.right = new Float32Array(capacityFrames);
  }

  /** Whether the stream plays (moves on) or is paused. */
  setPlaying(playing: boolean): void {
    this.playing = playing;
  }

  /**
   * Multiplies the sound of the project `mix` by `gain`: the loudness normalisation the export
   * applies to its mix, known once the whole mix is measured. The sound of another project is not
   * multiplied by it, whenever that is heard: an edit changes the mix, and a gain measured for one
   * mix would turn the next one too loud or too quiet. So a gain for a project whose sound is not
   * being played waits for its join (the gain changes over the join's own crossing,
   * `SEAM_FRAMES`); while it is, or while nothing is heard (paused and ramped out), the output
   * ramps to it (at once while nothing is heard, so that playing starts at the right level).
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
    this.normalizing = normalizing;
    if (mix === null) {
      this.gains.clear();
      this.levels.clear();
      this.rampOrSet(gain);
      return;
    }
    this.gains.delete(mix);
    this.gains.set(mix, { gain, measured });
    this.evict(this.gains, GAINS_KEPT);
    // The sound of that project is playing, or nothing is: the output goes to it now.
    const now = this.labelAt(this.readIndex);
    if (now === null || now.mix === mix) {
      this.take({ gain, measured }, mix, this.heardMix, NORM_RAMP_FRAMES);
    }
  }

  /**
   * Drops the oldest entries of `map` beyond `limit`, but not those of a project whose sound is
   * written and not played yet or is being played: its join must find its entry.
   */
  private evict(map: Map<number, unknown>, limit: number): void {
    if (map.size <= limit) return;
    const needed = this.neededMixes();
    for (const key of map.keys()) {
      if (map.size <= limit) return;
      if (!needed.has(key)) map.delete(key);
    }
  }

  /**
   * The projects whose entries must stay: the one heard, those written and not played, the
   * ancestors on the level chains of those, and the project a chain ends at with a measured gain.
   */
  private neededMixes(): Set<number | null> {
    const needed = new Set<number | null>([this.heardMix, ...this.labels.map((l) => l.mix)]);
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
   * The output goes to `entry`'s gain for the sound of `mix` over `frames` (at once while nothing
   * is heard). A gain that was not measured for its project, while sound is heard, is taken only
   * if it is no higher than the gain the output is at and is going to (during a ramp up the
   * second is the higher, and the first is what is heard), and no higher than the ceiling the
   * level of the sound next to the one it replaces sets: an edit that makes the sound 20 dB louder
   * must not be heard at the gain of the quieter sound until its own measure comes. It never
   * raises the level, so a measure that then fails leaves the sound quieter than it should be
   * until the next gain is told.
   */
  private take(
    entry: { gain: number; measured: boolean } | null,
    mix: number,
    before: number | null,
    frames: number,
    crossing = false,
    baked: number | null = null,
  ): void {
    const audible = this.playing || this.gain > 0;
    const choice = this.chooseGain(entry, mix, before);
    if (choice === null && baked === null) return;
    const gain = choice === null ? this.normTarget : choice.gain;
    const bound = choice?.bound ?? false;
    // While the new sound crosses with the old one, each has its own gain: the new sound takes its
    // gain at once and the old one keeps the one it had (`read` applies them to the sides).
    // Ramping over the crossing would multiply the new sound by the old gain (or the old sound by
    // the new one) where both are loud, a bump of several dB.
    if (crossing && audible) {
      this.norm = gain;
      this.normTarget = gain;
      this.normStep = 0;
      return;
    }
    // The frames of its crossing have the gain `baked` in them: the output starts from it (they
    // do not use the output's), and goes on to the gain told by now if that has changed.
    if (baked !== null && audible) {
      this.norm = baked;
      this.normTarget = baked;
      this.normStep = 0;
      if (gain !== baked) this.rampTo(gain, bound ? Math.max(1, Math.round(frames / 4)) : frames);
      return;
    }
    // A sound much louder than the one it replaces that does not cross with it (a seek) is brought
    // down within the first quarter of its join, while its own sound is still coming in: over the
    // whole join the product of the rising sound and the gain on its way down would be a bump of
    // its own. (A crossing, above, gives the new sound its gain at once.)
    this.rampOrSet(gain, bound ? Math.max(1, Math.round(frames / 4)) : frames);
  }

  /**
   * The gain `take` gives the sound of `mix` (and whether the ceiling bound it); null when the
   * output stays where it is. It changes nothing.
   */
  private chooseGain(
    entry: { gain: number; measured: boolean } | null,
    mix: number,
    before: number | null,
  ): { gain: number; bound: boolean } | null {
    const audible = this.playing || this.gain > 0;
    const ceiling = this.levelCeiling(mix, before);
    if (entry === null) {
      // No gain was told for this sound: the output stays where it is, or lower for its level.
      const gain = Math.min(this.normTarget, ceiling);
      return gain >= this.normTarget ? null : { gain, bound: true };
    }
    if (entry.measured) return { gain: entry.gain, bound: false };
    // While nothing is heard the gain is taken as told, but not above the ceiling: an edit made
    // while paused must not start to play at the gain of the sound it replaced.
    const others = audible ? Math.min(entry.gain, this.norm, this.normTarget) : entry.gain;
    return { gain: Math.min(others, ceiling), bound: ceiling < others };
  }

  /** The output goes to `gain` over `frames`, or at once while nothing is heard. */
  private rampOrSet(gain: number, frames: number = NORM_RAMP_FRAMES): void {
    if (!this.playing && this.gain <= 0) {
      this.norm = gain;
      this.normTarget = gain;
      this.normStep = 0;
      return;
    }
    this.rampTo(gain, frames);
  }

  /** The sound of the project `mix` starts to play: its gain, if one was told, is the output's. */
  private joinMix(mix: number): void {
    const before = this.heardMix;
    this.heardMix = mix;
    const fade = this.fade;
    const inFade =
      fade !== null &&
      fade.mix === mix &&
      this.readIndex >= fade.start &&
      this.readIndex < fade.start + fade.length;
    if (inFade) {
      fade.oldNorm = this.norm;
      fade.oldTarget = this.normTarget;
      fade.oldStep = this.normStep;
    }
    // A crossing already in the ring with its gains (see `foldFade`) has the sound's own gain in it.
    const baked = this.crossedMix.get(mix) ?? null;
    this.crossedMix.delete(mix);
    this.take(this.gains.get(mix) ?? null, mix, before, SEAM_FRAMES, inFade, baked);
  }

  /** The first label after `index` whose sound is of another project than `mix`. */
  private nextJoin(index: number, mix: number | null): Label | null {
    for (const label of this.labels) {
      if (label.stream > index && label.mix !== mix) return label;
    }
    return null;
  }

  private rampTo(gain: number, frames: number = NORM_RAMP_FRAMES): void {
    this.normTarget = gain;
    this.normStep = (gain - this.norm) / frames;
  }

  /** Whether the last `read` played frames of a crossing whose sides have gains of their own. */
  get crossing(): boolean {
    return this.crossedNow;
  }

  /** The normalisation gain the output is at now. */
  get normGain(): number {
    return this.norm;
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  /** Frames ready to play (written, not yet read). */
  get buffered(): number {
    return this.writeIndex - this.readIndex;
  }

  /** The stream's sound is all played: it ended and what it had is read. */
  get drained(): boolean {
    return this.finished && this.readIndex >= this.writeIndex;
  }

  /** Says that no more sound comes after what is written (a chunk after this takes it back). */
  finish(): void {
    this.finished = true;
  }

  /** Whether the last read had nothing to play although it should have. */
  get starved(): boolean {
    return this.starving;
  }

  /**
   * The video frame being heard: the one at the read position less the output's latency (the
   * sound has left the stream, and not yet the speakers); null before the first chunk.
   */
  get video(): number | null {
    return this.videoAt(Math.max(0, this.readIndex - this.latency));
  }

  /** How many frames the sound takes from the stream to the speakers (the context's output latency). */
  setLatency(frames: number): void {
    this.latency = Math.max(0, Math.round(frames));
  }

  /** The mixing (`Chunk.gen`) of the sound being heard; null before the first chunk. */
  get gen(): number | null {
    return this.labelAt(Math.max(0, this.readIndex - this.latency))?.gen ?? null;
  }

  private labelAt(index: number): Label | null {
    for (let i = this.labels.length - 1; i >= 0; i--) {
      if (this.labels[i]!.stream <= index) return this.labels[i]!;
    }
    return null;
  }

  private videoAt(index: number): number | null {
    const label = this.labelAt(index);
    return label === null ? null : label.video + (index - label.stream);
  }

  /**
   * The stream index of video frame `video` in the run it is written in; null when no run holds
   * it. It can be before the read position (the frame has been played).
   */
  private indexOf(video: number): number | null {
    for (let i = this.labels.length - 1; i >= 0; i--) {
      const label = this.labels[i]!;
      const end = i + 1 < this.labels.length ? this.labels[i + 1]!.stream : this.writeIndex;
      const at = label.stream + (video - label.video);
      if (video >= label.video && at < end) return at;
    }
    return null;
  }

  private slot(index: number): number {
    return index % this.capacity;
  }

  /** The value of a ramp from `from` to `target` by `step` a frame, `frames` frames on. */
  private rampValue(from: number, target: number, step: number, frames: number): number {
    if (step === 0 || from === target) return from;
    const value = from + step * frames;
    return step > 0 ? Math.min(target, value) : Math.max(target, value);
  }

  /**
   * The gain a frame of the project `mix` that has none in it gets, `ahead` frames from now: the
   * output's (and the ramp it is on) while that project is heard, else the gain its join has
   * fixed in the frames before it, else the one it is going to give.
   */
  private rawGain(mix: number | null, ahead: number): number {
    if (mix === null || mix === this.heardMix) {
      return this.rampValue(this.norm, this.normTarget, this.normStep, ahead);
    }
    const baked = this.crossedMix.get(mix);
    if (baked !== undefined) return baked;
    return (
      this.chooseGain(this.gains.get(mix) ?? null, mix, this.heardMix)?.gain ?? this.normTarget
    );
  }

  /** Whether the ring's frame `index` already has its gains in it. */
  private isBaked(index: number): boolean {
    for (const span of this.spans) if (index >= span.start && index < span.end) return true;
    return false;
  }

  private bake(start: number, end: number): void {
    this.spans.push({ start, end });
    // The oldest go first: they are the furthest from being played, or already played.
    if (this.spans.length > SPANS_KEPT) this.spans.shift();
  }

  /**
   * Adds the new sound of a crossing to the ring, for what of it is not played yet, with the
   * gain of each side in each frame: the old side's (the one the join fixed, going on to the
   * target it was ramping to, or the output's before the join) and the new side's (the output's
   * after the join, or the gain the join is going to give). The frames then play as they are. So
   * the old part still fading out does not jump to the new gain when a newer edit arrives, and
   * a ramp of the gain in progress is followed frame by frame.
   */
  private foldFade(): void {
    const fade = this.fade;
    this.fade = null;
    if (fade === null) return;
    const joined = fade.oldNorm !== null;
    const upcoming = this.chooseGain(this.gains.get(fade.mix) ?? null, fade.mix, this.heardMix);
    const joinGain = upcoming?.gain ?? this.normTarget;
    const first = Math.max(fade.start, this.readIndex);
    const end = Math.min(fade.start + fade.length, this.writeIndex);
    for (let index = first; index < end; index++) {
      const ahead = index - this.readIndex + 1;
      const oldGain =
        fade.oldNorm !== null
          ? this.rampValue(fade.oldNorm, fade.oldTarget, fade.oldStep, ahead)
          : this.rawGain(this.labelAt(fade.start - 1)?.mix ?? null, ahead);
      const newGain = joined
        ? this.rampValue(this.norm, this.normTarget, this.normStep, ahead)
        : joinGain;
      const slot = this.slot(index);
      this.left[slot] = this.left[slot]! * oldGain + this.fadeLeft[index - fade.start]! * newGain;
      this.right[slot] =
        this.right[slot]! * oldGain + this.fadeRight[index - fade.start]! * newGain;
    }
    if (end > first) this.bake(first, end);
    if (!joined) {
      this.crossedMix.set(fade.mix, joinGain);
      this.evictCrossed();
    }
  }

  private evictCrossed(): void {
    for (const key of this.crossedMix.keys()) {
      if (this.crossedMix.size <= SPANS_KEPT) return;
      this.crossedMix.delete(key);
    }
  }

  /** Drops what is written from `index` on (never what was read). */
  private truncate(index: number): void {
    this.writeIndex = Math.max(this.readIndex, Math.min(this.writeIndex, index));
    this.labels = this.labels.filter((label) => label.stream < this.writeIndex);
    this.spans = this.spans
      .map((span) => ({ start: span.start, end: Math.min(span.end, this.writeIndex) }))
      .filter((span) => span.end > span.start);
  }

  /** Frees the labels of runs that ended before the sound being heard (keeps the run it is in). */
  private prune(): void {
    const heard = Math.max(0, this.readIndex - this.latency);
    let keep = 0;
    for (let i = 0; i < this.labels.length; i++) {
      if (this.labels[i]!.stream <= heard) keep = i;
    }
    if (keep > 0) this.labels = this.labels.slice(keep);
    if (this.spans.length > 0) this.spans = this.spans.filter((span) => span.end > this.readIndex);
  }

  /** Ramps the frames from the read position to `end` down to nothing, in place. */
  private rampDown(end: number): void {
    const count = end - this.readIndex;
    for (let k = 0; k < count; k++) {
      const gain = 1 - (k + 1) / count;
      const slot = this.slot(this.readIndex + k);
      this.left[slot]! *= gain;
      this.right[slot]! *= gain;
    }
  }

  /**
   * Notes how loud the sound of `chunk`'s project is next to the sound it replaces, over the
   * frames from `start` that both hold: the old sound is the raw mix (the gains are applied as it
   * is read), so the ratio of the two is the ratio of the mixes. Nothing is noted when they are of
   * one project, the stretch is short, or either is silent. The ratio is an estimate from at most
   * 200 ms at the splice, used for the whole mix: an edit that changes only a later part of the
   * sound gives a ratio near 1 and no ceiling. The measure of the mix corrects it, and the
   * ceiling only ever lowers a gain.
   */
  private noteLevel(chunk: Chunk, start: number, skip: number, frames: number): void {
    const old = this.labelAt(start);
    if (old === null || old.mix === chunk.mix) return;
    const count = Math.min(this.writeIndex - start, frames - skip, LEVEL_FRAMES);
    if (count < LEVEL_MIN_FRAMES) return;
    let was = 0;
    let now = 0;
    for (let k = 0; k < count; k++) {
      const slot = this.slot(start + k);
      was += this.left[slot]! ** 2 + this.right[slot]! ** 2;
      now += chunk.left[skip + k]! ** 2 + chunk.right[skip + k]! ** 2;
    }
    // Written so that NaN counts as unusable too.
    if (!(was / (2 * count) >= LEVEL_FLOOR) || !(now / (2 * count) >= LEVEL_FLOOR)) return;
    const ratio = Math.sqrt(now / was);
    if (!Number.isFinite(ratio)) return;
    this.levels.delete(chunk.mix);
    this.levels.set(chunk.mix, {
      parent: old.mix,
      ratio: Math.min(LEVEL_MAX_RATIO, Math.max(1 / LEVEL_MAX_RATIO, ratio)),
    });
    this.evict(this.levels, LEVELS_KEPT);
  }

  /** Hands the stream a chunk of sound, joined as its `mode` says. */
  push(chunk: Chunk): void {
    const frames = Math.min(chunk.left.length, chunk.right.length);
    if (frames === 0) return;
    this.finished = false;
    if (chunk.mode !== 'append') this.foldFade();
    // The chunk's first `skip` frames are not used (the read position is past them already).
    let skip = 0;
    let rampIn = 0;
    let cross: { start: number; length: number; power: boolean } | null = null;
    switch (chunk.mode) {
      case 'append':
        break;
      case 'seek': {
        // What would have played next ramps out; with nothing audible it is simply dropped.
        const audible = this.playing && this.gain > 0 && this.buffered > 0;
        if (audible) {
          this.truncate(this.readIndex + SEAM_FRAMES);
          this.rampDown(this.writeIndex);
        } else this.truncate(this.readIndex);
        rampIn = this.playing || this.gain > 0 ? SEAM_FRAMES : 0;
        break;
      }
      case 'splice': {
        let start = this.indexOf(chunk.video);
        if (start === null) {
          // It is not in what is written (that ended): the sound moves instead.
          this.push({ ...chunk, mode: 'seek' });
          return;
        }
        if (start < this.readIndex) {
          skip = this.readIndex - start;
          start = this.readIndex;
        }
        if (skip >= frames) return;
        this.noteLevel(chunk, start, skip, frames);
        const length = Math.min(SEAM_FRAMES, this.writeIndex - start, frames - skip);
        this.truncate(start + length);
        cross = { start, length, power: false };
        break;
      }
      case 'loop': {
        const length = Math.min(SEAM_FRAMES, this.buffered, frames);
        cross = { start: this.writeIndex - length, length, power: true };
        break;
      }
    }
    // The frames of a crossing are written over the old sound; the rest go on after it.
    if (cross !== null) {
      const same = this.labelAt(cross.start)?.mix === chunk.mix;
      const end = cross.start + cross.length;
      const baked = this.spans.some((span) => span.start < end && span.end > cross!.start);
      if (same && !baked) {
        // One project's sound on both sides: one gain does for the sum.
        for (let k = 0; k < cross.length; k++) {
          const [old, now] = crossing(k, cross.length, cross.power);
          const slot = this.slot(cross.start + k);
          this.left[slot] = this.left[slot]! * old + chunk.left[skip + k]! * now;
          this.right[slot] = this.right[slot]! * old + chunk.right[skip + k]! * now;
        }
      } else if (baked) {
        // Frames of the old sound already have their gains in them, so the new sound gets the
        // gain it is going to be given, and the old sound's frames that have none, theirs.
        const upcoming = this.chooseGain(
          this.gains.get(chunk.mix) ?? null,
          chunk.mix,
          this.heardMix,
        );
        const newGain = upcoming?.gain ?? this.normTarget;
        for (let k = 0; k < cross.length; k++) {
          const index = cross.start + k;
          const [old, now] = crossing(k, cross.length, cross.power);
          const ahead = Math.max(0, index - this.readIndex) + 1;
          const raw = this.isBaked(index)
            ? 1
            : this.rawGain(this.labelAt(index)?.mix ?? null, ahead);
          const slot = this.slot(index);
          this.left[slot] = this.left[slot]! * raw * old + chunk.left[skip + k]! * now * newGain;
          this.right[slot] = this.right[slot]! * raw * old + chunk.right[skip + k]! * now * newGain;
        }
        this.bake(cross.start, end);
        if (!same) {
          this.crossedMix.set(chunk.mix, newGain);
          this.evictCrossed();
        }
      } else {
        for (let k = 0; k < cross.length; k++) {
          const [old, now] = crossing(k, cross.length, cross.power);
          const slot = this.slot(cross.start + k);
          this.left[slot] = this.left[slot]! * old;
          this.right[slot] = this.right[slot]! * old;
          this.fadeLeft[k] = chunk.left[skip + k]! * now;
          this.fadeRight[k] = chunk.right[skip + k]! * now;
        }
        this.fade = {
          start: cross.start,
          length: cross.length,
          mix: chunk.mix,
          oldNorm: null,
          oldTarget: 1,
          oldStep: 0,
        };
      }
      skip += cross.length;
    }
    const first = cross === null ? this.writeIndex : cross.start;
    const video = chunk.video + (cross === null ? 0 : skip - cross.length);
    // A run that goes on from the one before needs no label of its own.
    const expected = this.videoAt(first);
    if (
      cross !== null ||
      expected !== video ||
      this.labelAt(first)?.gen !== chunk.gen ||
      this.labelAt(first)?.mix !== chunk.mix
    ) {
      this.labels = this.labels.filter((label) => label.stream < first);
      this.labels.push({ stream: first, video, gen: chunk.gen, mix: chunk.mix });
    }
    const room = this.capacity - (this.writeIndex - this.readIndex);
    const count = Math.min(frames - skip, room);
    this.overflow += frames - skip - count;
    const at = this.writeIndex;
    for (let k = 0; k < count; k++) {
      const gain = k < rampIn ? (k + 1) / rampIn : 1;
      const slot = this.slot(at + k);
      this.left[slot] = chunk.left[skip + k]! * gain;
      this.right[slot] = chunk.right[skip + k]! * gain;
    }
    this.writeIndex = at + count;
  }

  /**
   * Plays `count` frames into `left` and `right`: the sound, at the loudness the stream is
   * ramping to (up while playing, down while paused). Returns how many of them were sound; the
   * rest are silence.
   */
  read(left: Float32Array, right: Float32Array, count: number): number {
    const step = 1 / SEAM_FRAMES;
    this.crossedNow = false;
    const here = this.labelAt(this.readIndex);
    if (here !== null && here.mix !== this.heardMix) this.joinMix(here.mix);
    let join = this.nextJoin(this.readIndex, here?.mix ?? this.heardMix);
    let played = 0;
    let starved = false;
    for (let i = 0; i < count; i++) {
      const target = this.playing ? 1 : 0;
      this.gain =
        this.gain < target
          ? Math.min(target, this.gain + step)
          : Math.max(target, this.gain - step);
      if (this.gain <= 0 && !this.playing) {
        left[i] = 0;
        right[i] = 0;
        continue;
      }
      if (this.readIndex >= this.writeIndex) {
        left[i] = 0;
        right[i] = 0;
        // Nothing to play: out of sound, and it comes back from silence.
        this.gain = 0;
        starved = this.playing && !this.finished;
        continue;
      }
      // The sound of another project starts here: the gain told for it is the output's from now.
      if (join !== null && this.readIndex >= join.stream) {
        this.joinMix(join.mix);
        join = this.nextJoin(this.readIndex, join.mix);
      }
      if (this.norm !== this.normTarget) {
        this.norm += this.normStep;
        if (this.normStep > 0 ? this.norm >= this.normTarget : this.norm <= this.normTarget) {
          this.norm = this.normTarget;
        }
      }
      const at = this.readIndex++;
      const slot = this.slot(at);
      let l = this.left[slot]!;
      let r = this.right[slot]!;
      if (this.spans.length > 0 && this.isBaked(at)) {
        // The gains of a crossing are in these frames already.
        this.crossedNow = true;
        left[i] = limit(l * this.gain, this.normalizing);
        right[i] = limit(r * this.gain, this.normalizing);
        played++;
        continue;
      }
      const fade = this.fade;
      if (fade !== null && at >= fade.start) {
        if (at < fade.start + fade.length) {
          let old = this.norm;
          if (fade.oldNorm !== null) {
            if (fade.oldNorm !== fade.oldTarget) {
              fade.oldNorm += fade.oldStep;
              if (
                fade.oldStep > 0 ? fade.oldNorm >= fade.oldTarget : fade.oldNorm <= fade.oldTarget
              ) {
                fade.oldNorm = fade.oldTarget;
              }
            }
            old = fade.oldNorm;
          }
          l = l * old + this.fadeLeft[at - fade.start]! * this.norm;
          r = r * old + this.fadeRight[at - fade.start]! * this.norm;
          this.crossedNow = true;
          if (at + 1 === fade.start + fade.length) this.fade = null;
          left[i] = limit(l * this.gain, this.normalizing);
          right[i] = limit(r * this.gain, this.normalizing);
          played++;
          continue;
        }
        this.fade = null;
      }
      left[i] = limit(l * this.gain * this.norm, this.normalizing);
      right[i] = limit(r * this.gain * this.norm, this.normalizing);
      played++;
    }
    this.starving = starved;
    this.prune();
    return played;
  }

  /** Forgets everything: nothing is written, the position is lost. */
  clear(): void {
    this.readIndex = 0;
    this.writeIndex = 0;
    this.labels = [];
    this.fade = null;
    this.spans = [];
    this.crossedMix.clear();
    this.gain = 0;
    this.starving = false;
    this.finished = false;
    // The sound that comes next joins afresh: the gain told for its project is taken then.
    this.heardMix = null;
  }
}
