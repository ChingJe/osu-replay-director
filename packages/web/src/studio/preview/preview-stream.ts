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
 * Every project's sound is played at that project's own normalisation gain, applied as the frames
 * play and never written into the ring: a gain that is told or that ramps while frames wait to play
 * applies to them when they play. The new sound of a crossing is kept apart from the old sound for
 * this (it is the other project's), and the gain of the sound that gives way is kept while it does.
 * A project's gain starts at once with its sound (a seek's, a crossing's, a sound that cuts in); a
 * gain that changes while the sound plays ramps, in equal steps of loudness, over the length
 * `StreamGains` sets (`NORM_RAMP_FRAMES`).
 *
 * Pausing and playing again ramp the sound over the same length. When the stream has nothing to
 * play while it should, it plays silence and does not move on (`starved`).
 */

import { StreamGains } from './preview-stream-gains.ts';
import { CrossingLayers, dropOlder, limit, weightIn, weightOut } from './preview-stream-parts.ts';
import type { Label, Layer, Owner } from './preview-stream-parts.ts';

/** The mix's sample rate (the audio schedule and `MixRenderer` work at it). */
export const PREVIEW_RATE = 48_000;
/** The length of every join and ramp, in frames: 10 ms. */
export const SEAM_FRAMES = 480;

/**
 * The frames of an edit's sound and of the sound it replaces that are compared for their level
 * (at most 200 ms), and the fewest that are (40 ms): a shorter stretch says too little.
 */
const LEVEL_FRAMES = 9600;
const LEVEL_MIN_FRAMES = 1920;
/** The mean square under which a stretch is taken for silence (-80 dBFS): its level says nothing. */
const LEVEL_FLOOR = 1e-8;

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

export class PreviewStream {
  private readonly left: Float32Array;
  private readonly right: Float32Array;
  private readonly capacity: number;
  /** Frames read and written since the start (the ring's index is the remainder). */
  private readIndex = 0;
  private writeIndex = 0;
  private labels: Label[] = [];
  /**
   * Whose mix the ring's own sound is, run by run. It is the project of the label, except in a
   * crossing, where the ring holds the old sound (the label is already the new one's).
   */
  private owners: Owner[] = [];
  /** The crossings written and not played yet: the new sound of each, apart from the ring's. */
  private readonly layers = new CrossingLayers(SEAM_FRAMES);
  /** Whether the last `read` played a crossing or began the sound of another project. */
  private crossedNow = false;
  /** The normalisation gains of the projects' sounds and the gain the output is at. */
  private readonly normalization = new StreamGains({
    isPlaying: () => this.playing,
    loudness: () => this.gain,
    mixAtRead: () => this.labelAt(this.readIndex)?.mix ?? null,
    writtenMixes: (visit) => {
      for (const label of this.labels) visit(label.mix);
      for (let i = 0; i < this.layers.count; i++) visit(this.layers.get(i).mix);
    },
    hasFramesToPlay: (mix) => this.hasFramesToPlay(mix),
  });
  /** The loudness the output is at (0–1), moving toward 1 while playing and 0 while paused. */
  private gain = 0;
  private playing = false;
  private starving = false;
  /** No more sound is coming: the video's sound ended. */
  private finished = false;
  /** How long the sound takes from the stream to the speakers, in frames. */
  private latency = 0;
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
   * Multiplies the sound of the project `mix` by `gain`, the loudness normalisation the export
   * applies to its mix (see `StreamGains.setNormalization`; `mix` null: all sound, now).
   */
  setNormalization(
    gain: number,
    normalizing = true,
    mix: number | null = null,
    measured = true,
  ): void {
    this.normalization.setNormalization(gain, normalizing, mix, measured);
  }

  /** Whether the ring or a crossing still holds frames of the project `mix` that are not played. */
  private readonly hasFramesToPlay = (mix: number): boolean => {
    for (let i = 0; i < this.layers.count; i++) {
      if (this.layers.get(i).mix === mix) return true;
    }
    for (let i = 0; i < this.owners.length; i++) {
      const end = i + 1 < this.owners.length ? this.owners[i + 1]!.stream : this.writeIndex;
      if (this.owners[i]!.mix === mix && end > this.readIndex) return true;
    }
    return false;
  };

  /** The first label after `index` whose sound is of another project than `mix`. */
  private nextJoin(index: number, mix: number | null): Label | null {
    for (const label of this.labels) {
      if (label.stream > index && label.mix !== mix) return label;
    }
    return null;
  }

  /** Whether the last `read` played a crossing (two sounds, each at its own gain) or began the sound of another project. */
  get crossing(): boolean {
    return this.crossedNow;
  }

  /** The normalisation gain the output is at now. */
  get normGain(): number {
    return this.normalization.norm;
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
    this.owners = this.owners.filter((owner) => owner.stream < this.writeIndex);
    this.layers.clip(this.writeIndex);
  }

  /** Frees the runs that ended before the sound being heard (keeps the run it is in). Allocates nothing. */
  private prune(): void {
    dropOlder(this.labels, Math.max(0, this.readIndex - this.latency));
    dropOlder(this.owners, this.readIndex);
    this.layers.dropBefore(this.readIndex);
  }

  /** Ramps the frames from the read position to `end` down to nothing, in place (a crossing's new sound too). */
  private rampDown(end: number): void {
    const count = end - this.readIndex;
    for (let k = 0; k < count; k++) {
      const gain = 1 - (k + 1) / count;
      const index = this.readIndex + k;
      const slot = this.slot(index);
      this.left[slot]! *= gain;
      this.right[slot]! *= gain;
      for (let i = 0; i < this.layers.count; i++) {
        const layer = this.layers.get(i);
        if (index >= layer.start && index < layer.start + layer.length) {
          layer.left[index - layer.start]! *= gain;
          layer.right[index - layer.start]! *= gain;
        }
      }
    }
  }

  /**
   * Takes back the crossing `layers[i]`, which has not begun to play: the old sound, and the new
   * sound of the crossings written before it, are whole again where it weighted them down (the
   * weight is divided out), and the layer is gone.
   */
  private takeBack(i: number): void {
    const layer = this.layers.get(i);
    const first = Math.max(layer.start, this.readIndex);
    const end = Math.min(layer.start + layer.length, this.writeIndex);
    for (let index = first; index < end; index++) {
      const weight = weightOut(index - layer.start, layer.span, layer.power);
      const slot = this.slot(index);
      this.left[slot] = this.left[slot]! / weight;
      this.right[slot] = this.right[slot]! / weight;
      // The crossings written before it, which it weighted down as well, are whole again too.
      for (let j = 0; j < i; j++) {
        const other = this.layers.get(j);
        if (index >= other.start && index < other.start + other.length) {
          other.left[index - other.start]! /= weight;
          other.right[index - other.start]! /= weight;
        }
      }
    }
    this.layers.remove(i);
  }

  /** Takes back the oldest crossing that has not begun to play. */
  private takeBackOldest(): void {
    for (let i = 0; i < this.layers.count; i++) {
      if (this.layers.get(i).start >= this.readIndex) {
        this.takeBack(i);
        return;
      }
    }
    // All have begun: only 32 splices each clamped to one frame past the read position get here.
    // The oldest is dropped without dividing its weight out, so the sound can only get quieter.
    this.layers.remove(0);
  }

  /**
   * An edit replaces the sound from its own start on, so the crossings that start at or after
   * that frame (none of them has played: nothing is behind the read position) are taken back.
   * A crossing that started before it goes on, and the new crossing goes out of what is in it.
   */
  private replaceCrossings(from: number): void {
    for (let i = this.layers.count - 1; i >= 0; i--) {
      if (this.layers.get(i).start >= from) this.takeBack(i);
    }
  }

  /** Whether the ring's sound in `[start, end)` is all of the project `mix`, with no pending crossing on it. */
  private ownedBy(start: number, end: number, mix: number): boolean {
    if (this.layers.overlaps(start, end)) return false;
    let i = this.owners.length - 1;
    while (i >= 0 && this.owners[i]!.stream > start) i--;
    if (i < 0 || this.owners[i]!.mix !== mix) return false;
    for (let j = i + 1; j < this.owners.length && this.owners[j]!.stream < end; j++) {
      if (this.owners[j]!.mix !== mix) return false;
    }
    return true;
  }

  /**
   * Writes the frames of a crossing. The old sound, in the ring, is weighted down in place; the
   * new sound goes to a layer of its own, weighted up, when it is of another project than the old
   * (each is played at its own gain) or a pending crossing holds those frames (taking that back
   * divides its weight out of the ring), and straight into the ring otherwise. A crossing that is
   * still going on is weighted down as well. With no room for one more layer, the oldest crossing
   * that has not begun is taken back: that edit's sound then cuts in with no crossing, rather than
   * being played at a gain that was made up.
   */
  private writeCrossing(
    chunk: Chunk,
    cross: { start: number; length: number; power: boolean },
    skip: number,
  ): void {
    for (let k = 0; k < cross.length; k++) {
      const out = weightOut(k, cross.length, cross.power);
      const index = cross.start + k;
      for (let i = 0; i < this.layers.count; i++) {
        const other = this.layers.get(i);
        if (index >= other.start && index < other.start + other.length) {
          other.left[index - other.start]! *= out;
          other.right[index - other.start]! *= out;
        }
      }
    }
    let layer: Layer | null = null;
    if (cross.length > 0 && !this.ownedBy(cross.start, cross.start + cross.length, chunk.mix)) {
      if (this.layers.count >= CrossingLayers.MAX) this.takeBackOldest();
      layer = this.layers.add(cross.start, cross.length, chunk.mix, cross.power);
    }
    for (let k = 0; k < cross.length; k++) {
      const out = weightOut(k, cross.length, cross.power);
      const into = weightIn(k, cross.length, cross.power);
      const slot = this.slot(cross.start + k);
      if (layer === null) {
        this.left[slot] = this.left[slot]! * out + chunk.left[skip + k]! * into;
        this.right[slot] = this.right[slot]! * out + chunk.right[skip + k]! * into;
      } else {
        this.left[slot]! *= out;
        this.right[slot]! *= out;
        layer.left[k] = chunk.left[skip + k]! * into;
        layer.right[k] = chunk.right[skip + k]! * into;
      }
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
    this.normalization.noteLevel(chunk.mix, old.mix, ratio);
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
        this.replaceCrossings(start);
        this.noteLevel(chunk, start, skip, frames);
        const length = Math.min(SEAM_FRAMES, this.writeIndex - start, frames - skip);
        this.truncate(start + length);
        cross = { start, length, power: false };
        break;
      }
      case 'loop': {
        const length = Math.min(SEAM_FRAMES, this.buffered, frames);
        const start = this.writeIndex - length;
        this.replaceCrossings(start);
        cross = { start, length, power: true };
        break;
      }
    }
    // The frames of a crossing are written over the old sound; the rest go on after it.
    if (cross !== null) {
      this.writeCrossing(chunk, cross, skip);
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
    if (this.owners[this.owners.length - 1]?.mix !== chunk.mix) {
      this.owners.push({ stream: at, mix: chunk.mix });
    }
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
   * rest are silence. Each project's sound is played at that project's own gain: the ring's at
   * its owner's, a crossing's new sound at the project that joined with it, so a gain that is
   * told, or ramps, while frames wait to play applies to them when they play. Nothing is
   * allocated here.
   */
  read(left: Float32Array, right: Float32Array, count: number): number {
    const step = 1 / SEAM_FRAMES;
    this.crossedNow = false;
    const here = this.labelAt(this.readIndex);
    if (
      here !== null &&
      here.mix !== this.normalization.heardMix &&
      this.normalization.joinMix(here.mix)
    ) {
      this.crossedNow = true;
    }
    let join = this.nextJoin(this.readIndex, here?.mix ?? this.normalization.heardMix);
    let owner = -1;
    for (let i = 0; i < this.owners.length && this.owners[i]!.stream <= this.readIndex; i++)
      owner = i;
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
        if (this.normalization.joinMix(join.mix)) this.crossedNow = true;
        join = this.nextJoin(this.readIndex, join.mix);
      }
      this.normalization.advance();
      const at = this.readIndex++;
      const slot = this.slot(at);
      while (owner + 1 < this.owners.length && this.owners[owner + 1]!.stream <= at) owner++;
      const gain = this.normalization.mixGain(owner >= 0 ? this.owners[owner]!.mix : null);
      let l: number;
      let r: number;
      if (this.layers.count === 0) {
        l = limit(this.left[slot]! * this.gain * gain, this.normalization.normalizing);
        r = limit(this.right[slot]! * this.gain * gain, this.normalization.normalizing);
      } else {
        // The ring's sound and the new sound of every crossing that holds the frame, each at the
        // gain of its own project.
        let sumLeft = this.left[slot]! * gain;
        let sumRight = this.right[slot]! * gain;
        for (let j = 0; j < this.layers.count; j++) {
          const layer = this.layers.get(j);
          if (at < layer.start || at >= layer.start + layer.length) continue;
          const into = this.normalization.mixGain(layer.mix);
          sumLeft += layer.left[at - layer.start]! * into;
          sumRight += layer.right[at - layer.start]! * into;
          this.crossedNow = true;
        }
        l = limit(sumLeft * this.gain, this.normalization.normalizing);
        r = limit(sumRight * this.gain, this.normalization.normalizing);
      }
      // A sound that is not a number is never played.
      left[i] = Number.isNaN(l) ? 0 : l;
      right[i] = Number.isNaN(r) ? 0 : r;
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
    this.owners = [];
    this.layers.clear();
    this.gain = 0;
    this.starving = false;
    this.finished = false;
    this.normalization.reset();
  }
}
