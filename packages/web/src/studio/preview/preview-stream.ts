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

/**
 * How long a gain that waits for the sound it belongs to is waited for, in frames: a second. The
 * sound normally comes within a few chunks; this only keeps a gain from being held back for ever
 * when the mixing it waits for never plays.
 */
const NORM_WAIT_FRAMES = PREVIEW_RATE;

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
}

/** The gains of a crossing at `k` of `length` frames: the old sound's and the new one's. */
function crossing(k: number, length: number, power: boolean): [number, number] {
  const u = (k + 0.5) / length;
  return power ? [Math.cos((u * Math.PI) / 2), Math.sin((u * Math.PI) / 2)] : [1 - u, u];
}

export class PreviewStream {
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
  /**
   * A gain that waits for the sound of the mixing `gen` (or a later one) to be heard: `left` is
   * how many more frames of sound are played before it is given up on, and `at` the stream index
   * where that sound starts, once it is written.
   */
  private waiting: {
    gain: number;
    gen: number;
    left: number;
    at: number | null;
    /** The first mixing that is of another project than the gain's: heard before the gain's own, the gain is dropped. */
    drop: number | null;
  } | null = null;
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
   * Multiplies the sound by `gain` from now on: the loudness normalisation the export applies to
   * its mix, known once the whole mix is measured. The output ramps to it, so that it is not
   * heard; while nothing is heard (paused, and the pause has ramped out) it is taken at once, so
   * that playing starts at the right level, not at the old one on its way to the new.
   *
   * `gen` is the mixing (`Chunk.gen`) the gain was worked out for: a gain that follows an edit is
   * for the edited sound, which comes a moment after the edit (the mix worker is busy measuring
   * it), so the gain is held back and changes over the join of that sound (`SEAM_FRAMES`, the
   * length of the join's own crossing), and does not turn the old sound down or up for the edited
   * one; paused, the sound that is written but not heard yet is the old one, and plays at the old
   * gain when play resumes. With none, or once the sound of `gen` or a later one is heard, it ramps
   * now (at once while nothing is heard).
   *
   * `normalizing` is whether the mix is normalised at all: it sets where the output limiter starts.
   */
  setNormalization(gain: number, gen: number | null = null, normalizing = true): void {
    this.waiting = null;
    this.normalizing = normalizing;
    if (gen !== null && !this.reached(gen)) {
      this.waiting = { gain, gen, left: NORM_WAIT_FRAMES, at: null, drop: null };
      return;
    }
    if (!this.playing && this.gain <= 0) {
      this.norm = gain;
      this.normTarget = gain;
      this.normStep = 0;
      return;
    }
    this.rampTo(gain);
  }

  /**
   * The mixing `gen` is of a project that no gain held so far was measured for (an edit changed
   * the mix). A gain that waits for the sound of an earlier mixing is for the old project: if the
   * sound of `gen` or a later mixing is heard before that earlier sound is, the gain is not taken
   * for it (the sound goes on at the gain it has, or a lower one the held gain is), and the gain
   * measured for that project comes with its own mixing.
   */
  seal(gen: number): void {
    const held = this.waiting;
    if (held !== null && held.gen < gen) held.drop = Math.min(held.drop ?? gen, gen);
  }

  /** What a gain that waited for sound that did not come is taken as: never above the gain the output is going to, if it is of another project. */
  private takenGain(held: { gain: number; drop: number | null }): number {
    return held.drop === null ? held.gain : Math.min(held.gain, this.normTarget);
  }

  private rampTo(gain: number, frames: number = NORM_RAMP_FRAMES): void {
    this.normTarget = gain;
    this.normStep = (gain - this.norm) / frames;
  }

  /** The first written label of the mixing `gen` or a later one, and the stream index its sound starts at. */
  private startLabel(gen: number): { start: number; gen: number } | null {
    for (const label of this.labels) {
      if (label.gen >= gen) return { start: Math.max(label.stream, 0), gen: label.gen };
    }
    return null;
  }

  /** Whether the sound being played is of the mixing `gen` or a later one (or nothing is written to say). */
  private reached(gen: number): boolean {
    const label = this.labelAt(this.readIndex);
    return label === null || label.gen >= gen;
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

  /** Drops what is written from `index` on (never what was read). */
  private truncate(index: number): void {
    this.writeIndex = Math.max(this.readIndex, Math.min(this.writeIndex, index));
    this.labels = this.labels.filter((label) => label.stream < this.writeIndex);
  }

  /** Frees the labels of runs that ended before the sound being heard (keeps the run it is in). */
  private prune(): void {
    const heard = Math.max(0, this.readIndex - this.latency);
    let keep = 0;
    for (let i = 0; i < this.labels.length; i++) {
      if (this.labels[i]!.stream <= heard) keep = i;
    }
    if (keep > 0) this.labels = this.labels.slice(keep);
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

  /** Hands the stream a chunk of sound, joined as its `mode` says. */
  push(chunk: Chunk): void {
    const frames = Math.min(chunk.left.length, chunk.right.length);
    if (frames === 0) return;
    this.finished = false;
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
      for (let k = 0; k < cross.length; k++) {
        const [old, now] = crossing(k, cross.length, cross.power);
        const slot = this.slot(cross.start + k);
        this.left[slot] = this.left[slot]! * old + chunk.left[skip + k]! * now;
        this.right[slot] = this.right[slot]! * old + chunk.right[skip + k]! * now;
      }
      skip += cross.length;
    }
    const first = cross === null ? this.writeIndex : cross.start;
    const video = chunk.video + (cross === null ? 0 : skip - cross.length);
    // A run that goes on from the one before needs no label of its own.
    const expected = this.videoAt(first);
    if (cross !== null || expected !== video || this.labelAt(first)?.gen !== chunk.gen) {
      this.labels = this.labels.filter((label) => label.stream < first);
      this.labels.push({ stream: first, video, gen: chunk.gen });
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
    const held = this.waiting;
    if (held !== null) {
      // Worked out again at every read: a seek can drop the sound it was found in.
      const found = this.startLabel(held.gen);
      held.at = found?.start ?? null;
      if (found !== null && held.drop !== null && found.gen >= held.drop) {
        // The sound of the edited project comes before the gain's own: the gain is not for it.
        this.waiting = null;
        this.rampTo(this.takenGain(held));
      }
    }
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
      // Only sound that is played counts against waiting: not a pause, not a starved stream.
      const waiting = this.waiting;
      if (waiting !== null && --waiting.left <= 0) {
        // Given up on: the sound it waits for did not come in time.
        this.waiting = null;
        this.rampTo(this.takenGain(waiting));
      }
      // The sound the gain waits for starts here: the gain changes over its join.
      if (waiting?.at != null && this.readIndex >= waiting.at) {
        this.waiting = null;
        this.rampTo(waiting.gain, SEAM_FRAMES);
      }
      if (this.norm !== this.normTarget) {
        this.norm += this.normStep;
        if (this.normStep > 0 ? this.norm >= this.normTarget : this.norm <= this.normTarget) {
          this.norm = this.normTarget;
        }
      }
      const slot = this.slot(this.readIndex++);
      left[i] = limit(this.left[slot]! * this.gain * this.norm, this.normalizing);
      right[i] = limit(this.right[slot]! * this.gain * this.norm, this.normalizing);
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
    this.gain = 0;
    this.starving = false;
    this.finished = false;
    // A gain that waited for sound that will not come is taken now.
    const held = this.waiting;
    this.waiting = null;
    if (held !== null) this.rampTo(this.takenGain(held));
  }
}
