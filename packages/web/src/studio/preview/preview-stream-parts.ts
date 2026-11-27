/**
 * Parts of the preview stream that are not its ring: the output limiter, the weights of a
 * crossing, the crossings that are written and not played yet, and the gains of the sounds on
 * their way out.
 */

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

/** The weight of the old sound at frame `k` of a crossing `length` frames long. */
export function weightOut(k: number, length: number, power: boolean): number {
  const u = (k + 0.5) / length;
  return power ? Math.cos((u * Math.PI) / 2) : 1 - u;
}

/** The weight of the new sound at frame `k` of a crossing `length` frames long. */
export function weightIn(k: number, length: number, power: boolean): number {
  const u = (k + 0.5) / length;
  return power ? Math.sin((u * Math.PI) / 2) : u;
}

/** Where a run of the stream's frames is in the video. */
export interface Label {
  /** The stream index of the run's first frame. */
  readonly stream: number;
  /** The video frame of it. */
  readonly video: number;
  readonly gen: number;
  readonly mix: number;
}

/** Where the ring's own sound (the old sound of a crossing included) is of one project's mix. */
export interface Owner {
  /** The stream index of the run's first frame. */
  readonly stream: number;
  readonly mix: number;
}

/**
 * The new sound of a crossing, kept apart from the ring, which holds the old sound already faded
 * out. The two are of different projects and each has its own gain when they are played, so
 * neither's gain is written into the sound before the frames play.
 */
export interface Layer {
  /** The stream index of its first frame, and how many of its frames are left (a later edit cuts it short). */
  start: number;
  length: number;
  /** The length of the crossing it was made for: its weights, which are taken back when it is cut, are of this. */
  span: number;
  /** The project whose sound it is. */
  mix: number;
  power: boolean;
  readonly left: Float32Array;
  readonly right: Float32Array;
}

/**
 * The crossings that are written and not played yet, in a pool
 * made once: nothing is allocated while the stream plays.
 */
export class CrossingLayers {
  static readonly MAX = 32;
  private readonly pool: Layer[] = [];
  count = 0;

  constructor(frames: number) {
    for (let i = 0; i < CrossingLayers.MAX; i++) {
      this.pool.push({
        start: 0,
        length: 0,
        span: 0,
        mix: 0,
        power: false,
        left: new Float32Array(frames),
        right: new Float32Array(frames),
      });
    }
  }

  get(i: number): Layer {
    return this.pool[i]!;
  }

  /** A layer after the last one; null when the pool is used up. Layers may overlap: a frame is the sum of those that hold it. */
  add(start: number, length: number, mix: number, power: boolean): Layer | null {
    if (this.count >= CrossingLayers.MAX) return null;
    const layer = this.pool[this.count++]!;
    layer.start = start;
    layer.length = length;
    layer.span = length;
    layer.mix = mix;
    layer.power = power;
    return layer;
  }

  /** Whether any layer holds a frame of `[start, end)`. */
  overlaps(start: number, end: number): boolean {
    for (let i = 0; i < this.count; i++) {
      const layer = this.pool[i]!;
      if (layer.start < end && start < layer.start + layer.length) return true;
    }
    return false;
  }

  remove(i: number): void {
    const gone = this.pool[i]!;
    for (let j = i; j < this.count - 1; j++) this.pool[j] = this.pool[j + 1]!;
    this.pool[this.count - 1] = gone;
    this.count--;
  }

  /** Forgets the layers that end at or before `index`. */
  dropBefore(index: number): void {
    for (let i = this.count - 1; i >= 0; i--) {
      if (this.pool[i]!.start + this.pool[i]!.length <= index) this.remove(i);
    }
  }

  /** Forgets what is at or after `index`. */
  clip(index: number): void {
    for (let i = this.count - 1; i >= 0; i--) {
      const layer = this.pool[i]!;
      if (layer.start >= index) this.remove(i);
      else if (layer.start + layer.length > index) layer.length = index - layer.start;
    }
  }

  clear(): void {
    this.count = 0;
  }
}

/** How many sounds on their way out keep a gain of their own. */
const OUTGOING_MAX = 32;

/**
 * The gain of each sound that is no longer the one heard but has frames still to play (the old
 * sound of a crossing): the gain it was at when the next one joined, going on to the target it
 * was ramping to. Kept in arrays made once.
 */
export class OutgoingGains {
  private readonly mix = new Float64Array(OUTGOING_MAX);
  private readonly value = new Float64Array(OUTGOING_MAX);
  private readonly target = new Float64Array(OUTGOING_MAX);
  private readonly step = new Float64Array(OUTGOING_MAX);
  private count = 0;

  /** Notes the gain of `mix` as it leaves, replacing what was noted of it; the oldest note goes when there are too many. */
  set(mix: number, value: number, target: number, step: number): void {
    this.remove(mix);
    if (this.count === OUTGOING_MAX) this.removeAt(0);
    const i = this.count++;
    this.mix[i] = mix;
    this.value[i] = value;
    this.target[i] = target;
    this.step[i] = step;
  }

  remove(mix: number): void {
    for (let i = 0; i < this.count; i++) {
      if (this.mix[i] === mix) {
        this.removeAt(i);
        return;
      }
    }
  }

  private removeAt(i: number): void {
    for (let j = i; j < this.count - 1; j++) {
      this.mix[j] = this.mix[j + 1]!;
      this.value[j] = this.value[j + 1]!;
      this.target[j] = this.target[j + 1]!;
      this.step[j] = this.step[j + 1]!;
    }
    this.count--;
  }

  /** The gain of `mix` now; NaN when none is noted. */
  gainOf(mix: number): number {
    for (let i = 0; i < this.count; i++) if (this.mix[i] === mix) return this.value[i]!;
    return Number.NaN;
  }

  /** Forgets the gains of the sounds that `used` says have no frames left to play. */
  prune(used: (mix: number) => boolean): void {
    for (let i = this.count - 1; i >= 0; i--) if (!used(this.mix[i]!)) this.removeAt(i);
  }

  /** Moves every gain on by a frame. */
  advance(): void {
    for (let i = 0; i < this.count; i++) {
      const target = this.target[i]!;
      if (this.value[i] === target) continue;
      const next = this.value[i]! * this.step[i]!;
      this.value[i] = this.step[i]! > 1 ? Math.min(target, next) : Math.max(target, next);
    }
  }

  /** Sends every gain to `target` over `frames`. */
  retarget(target: number, frames: number): void {
    for (let i = 0; i < this.count; i++) {
      this.target[i] = target;
      this.step[i] = (target / this.value[i]!) ** (1 / frames);
    }
  }

  clear(): void {
    this.count = 0;
  }
}

/** Drops the entries of `list` before the last one that begins at or before `index` (that one covers it), in place. */
export function dropOlder<T extends { readonly stream: number }>(list: T[], index: number): void {
  let keep = 0;
  for (let i = 0; i < list.length; i++) if (list[i]!.stream <= index) keep = i;
  if (keep === 0) return;
  for (let i = keep; i < list.length; i++) list[i - keep] = list[i]!;
  list.length -= keep;
}
