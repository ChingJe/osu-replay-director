/**
 * The renderer behind `mix`: produces a plan's samples block after block, in blocks of any size.
 * Every output sample is the sum of the cues over it, added in the same order whatever the blocks
 * are (music cues, then sounds, each in the order they start and in plan order among those that
 * start together, then the sound of media files in plan order), and every
 * gain is a function of the sample's own time, so rendering in one go or in blocks gives the same
 * bits.
 */

import { EXPORT_SAMPLE_RATE, fillGains, fillLevel as fillLevelOf } from '@ord/core';
import type { GainCurve } from '@ord/core';
import type { Level } from '@ord/core/edit';
import { MusicRenderer, needsStretch, playsFrameForFrame } from '../../audio/music-render.ts';
import type { MusicSpeed } from '../../audio/music-render.ts';
import { TempoStretcher } from '../../audio/time-stretch.ts';
import type { PcmSource } from '../../audio/time-stretch.ts';
import { SparsePcm } from '../../render/media/sparse-pcm.ts';
import { downmixFrame, downmixed } from './downmix.ts';
import { MediaSpeedVoice } from './media-speed.ts';
import type { FrameReader } from './media-speed.ts';
import type { MediaCue, MixPlan, MixSound, MusicCue, Pcm, SoundCue } from './mix-types.ts';
import type { MixAssets } from './mixer.ts';
import { TrackBuses } from './mix-meter.ts';
import type { RenderLevels } from './mix-meter.ts';

const MS_PER_FRAME = 1000 / EXPORT_SAMPLE_RATE;

/**
 * A loop (slider slide, spinner spin) fades out over its last frames wherever it stops, so that
 * cutting the sample off mid-wave does not click: 8 ms.
 */
const LOOP_FADE_FRAMES = Math.round(0.008 * EXPORT_SAMPLE_RATE);

/** The gain of `level` for `count` frames from `firstFrame` into `out` (see core's `fillLevel`). */
function fillLevel(
  level: Level,
  firstFrame: number,
  out: Float32Array,
  scratch: Float32Array,
  count: number,
): void {
  fillLevelOf(level, firstFrame, MS_PER_FRAME, out, scratch, count);
}

/** The frame at which a level that ends at 0 ends (the sound is cut off there); `Infinity` for a level that does not. */
function levelEnd(level: Level): number {
  let end = Number.POSITIVE_INFINITY;
  for (const curve of level.curves) {
    const last = curve.at(-1);
    if (last !== undefined && last.gain === 0)
      end = Math.min(end, Math.ceil(last.at / MS_PER_FRAME) + 1);
  }
  return end;
}

/** The steady rate of a sample played once (a storyboard's at the play's rate); 1 for a loop or none. */
function onceRate(cue: SoundCue): number {
  return cue.loopUntil === undefined && typeof cue.rate === 'number' ? cue.rate : 1;
}

/** Output frame of video time `ms`. */
function frameAt(ms: number): number {
  return Math.round(ms / MS_PER_FRAME);
}

/** A stereo pair of channels (the same array twice for a mono source). */
type Stereo = readonly [Float32Array, Float32Array];

/** `pcm` as a stereo pair: a mono source on both sides, more than two channels mixed down. */
function stereoOf(pcm: Pcm): Stereo | null {
  return downmixed(pcm.channels);
}

/** Catmull-Rom spline between `p1` (t = 0) and `p2` (t = 1). */
function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  return (
    p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)))
  );
}

/** `channel` at fractional frame `x` (cubic), silence outside it. */
function cubicAt(channel: Float32Array, x: number): number {
  const i = Math.floor(x);
  const at = (k: number): number => (k >= 0 && k < channel.length ? channel[k]! : 0);
  return catmullRom(at(i - 1), at(i), at(i + 1), at(i + 2), x - i);
}

/** `pcm` resampled to the output rate (cubic), as a stereo pair. */
function resampled(pcm: Pcm): Stereo | null {
  const stereo = stereoOf(pcm);
  if (stereo === null) return null;
  if (pcm.sampleRate === EXPORT_SAMPLE_RATE) return stereo;
  const step = pcm.sampleRate / EXPORT_SAMPLE_RATE;
  const length = Math.round(stereo[0].length / step);
  const convert = (channel: Float32Array): Float32Array => {
    const out = new Float32Array(length);
    for (let j = 0; j < length; j++) out[j] = cubicAt(channel, j * step);
    return out;
  };
  const left = convert(stereo[0]);
  return [left, stereo[1] === stereo[0] ? left : convert(stereo[1])];
}

/**
 * A sparse sound (the windows of a media file) as the mixer reads it at the output rate: a frame
 * of the stereo pair, resampled (cubic) from the track's own rate as `resampled` does for a whole
 * sound, so that every frame is the same as it would be from the whole track.
 */
class SparseStereo {
  /** The frames the sound has at the output rate. */
  readonly length: number;
  private readonly sound: SparsePcm;
  private readonly step: number;
  private readonly values: [number, number][] = [
    [0, 0],
    [0, 0],
    [0, 0],
    [0, 0],
  ];

  constructor(sound: SparsePcm) {
    this.sound = sound;
    this.step = sound.sampleRate / EXPORT_SAMPLE_RATE;
    this.length = Math.round(sound.frames / this.step);
  }

  private at(k: number, into: [number, number]): void {
    downmixFrame(this.sound, k, this.sound.channelCount, into);
  }

  /** Frame `j` of the output rate: written to `out`. */
  read(j: number, out: [number, number]): void {
    if (this.step === 1) {
      this.at(j, out);
      return;
    }
    const x = j * this.step;
    const i = Math.floor(x);
    const t = x - i;
    for (let k = 0; k < 4; k++) this.at(i - 1 + k, this.values[k]!);
    const v = this.values;
    for (let c = 0; c < 2; c++) {
      out[c] = catmullRom(v[0]![c]!, v[1]![c]!, v[2]![c]!, v[3]![c]!, t);
    }
  }
}

/** A cue being rendered: its frames and how to produce the next ones. */
interface MusicVoice {
  readonly cue: MusicCue;
  readonly first: number;
  readonly end: number;
  /** Writes frames `from`–`from + count` of the cue (counted from `first`) to `out`. */
  readonly render: (out: Stereo, count: number) => void;
}

/** The song as a two-channel source at its own rate. */
function songSource(music: Pcm): PcmSource | null {
  const stereo = stereoOf(music);
  return stereo === null ? null : { channels: stereo, sampleRate: music.sampleRate };
}

/** The speed of a cue relative to the output's frames, for a song at `sampleRate`. */
function outputSpeed(speed: MusicSpeed, sampleRate: number): MusicSpeed {
  const ratio = sampleRate / EXPORT_SAMPLE_RATE;
  return { rate: speed.rate * ratio, pitch: speed.pitch * ratio };
}

/**
 * A steady cue: the player's `MusicRenderer`, played on from the cue's start. Its stretcher's
 * analysis of the song is cached by the song's arrays, so cues of the same song (one `source`)
 * share it.
 */
function steadyVoice(
  cue: MusicCue,
  source: PcmSource,
  first: number,
  end: number,
  skip: number,
): MusicVoice {
  const renderer = new MusicRenderer(source, outputSpeed(cue.speed, source.sampleRate));
  // `skip` frames of the cue are gone already (a render that starts in the middle of it: only
  // when the cue plays frame for frame, so that they are `skip` frames of the song).
  renderer.seek((cue.from * source.sampleRate) / 1000 + skip);
  return {
    cue,
    first,
    end,
    render: (out, count) => {
      renderer.render(count, out as unknown as Float32Array[]);
    },
  };
}

/**
 * A wind-down cue: the rate falls linearly from the cue's rate to 0 over its length and the pitch
 * falls with it, so the tempo change of the play (DT keeps its pitch) stays the same. The song is
 * time-stretched to that tempo once, then read at a falling step. Rendered whole at once (a
 * failure effect is at most a few seconds).
 */
function windDownVoice(cue: MusicCue, source: PcmSource, first: number, end: number): MusicVoice {
  const speed = outputSpeed(cue.speed, source.sampleRate);
  const length = end - first;
  const wind = cue.windDown!;
  // The wind-down's whole length and the part of it gone before the cue, in output frames.
  const total = Math.max(1, frameAt(wind.total));
  const gone = frameAt(wind.elapsed);
  const position = (cue.from * source.sampleRate) / 1000;
  const whole = Math.floor(position);
  const tempo = speed.rate / speed.pitch;
  // Stream frame x of the stretched song is source frame `whole + x * tempo`.
  const origin = (position - whole) / tempo;
  const streamOf = (j: number): number =>
    origin + speed.pitch * (j - (gone * j + (j * (j - 1)) / 2) / total);
  const needed = Math.ceil(streamOf(length)) + 3;
  const stream: Float32Array[] = [new Float32Array(needed), new Float32Array(needed)];
  if (needsStretch(speed)) {
    const stretcher = new TempoStretcher(source, tempo);
    stretcher.seek(whole);
    stretcher.read(stream, 0, needed);
  } else {
    for (let c = 0; c < 2; c++) {
      const channel = source.channels[c]!;
      const from = Math.max(0, whole);
      const to = Math.min(channel.length, whole + needed);
      if (to > from) stream[c]!.set(channel.subarray(from, to), from - whole);
    }
  }
  const rendered: Stereo = [new Float32Array(length), new Float32Array(length)];
  for (let j = 0; j < length; j++) {
    const x = streamOf(j);
    for (let c = 0; c < 2; c++) rendered[c]![j] = cubicAt(stream[c]!, x);
  }
  let next = 0;
  return {
    cue,
    first,
    end,
    render: (out, count) => {
      for (let c = 0; c < 2; c++) out[c]!.set(rendered[c]!.subarray(next, next + count));
      next += count;
    },
  };
}

/** A sound cue's frames and, for a loop, where in the sample it is. */
interface SoundVoice {
  readonly cue: SoundCue;
  readonly sample: Stereo | null;
  readonly first: number;
  readonly end: number;
  /** The frames of the sample already gone at `first` (a range cut into it; fractional at a rate other than 1); 0 for a loop. */
  readonly skip: number;
  /** For a loop with a rate curve: the sample position of the next frame. */
  position: number;
}

/** A media cue with its frames in the output. */
interface MediaEntry {
  cue: MediaCue;
  first: number;
  end: number;
  /** The frame of the (resampled) sound at `first`, and where it wraps (0: it does not). */
  from: number;
  period: number;
  /** Plays the file at a speed other than 1; made when the cue first sounds. */
  voice?: MediaSpeedVoice;
}

/** Where a cue of the plan sounds in the output, as the renderer has it. */
export interface CueSpan {
  readonly kind: 'music' | 'sound' | 'media';
  readonly cue: MusicCue | SoundCue | MediaCue;
  /** The output frames it sounds in: [first, end). */
  readonly first: number;
  readonly end: number;
  /**
   * Whether its sound at a frame depends on the frames of the cue before it (a stretched song,
   * a wind-down, a loop at a rate that changes, a file at another speed): a render has to start
   * it from its first frame. The others can be started anywhere in their span.
   */
  readonly stateful: boolean;
}

/** Renders a mix plan block by block; see the file's comment. */
export class MixRenderer {
  readonly length: number;
  private readonly source: PcmSource | null;
  private readonly samples = new Map<string, Stereo | null>();
  private readonly sparse = new Map<string, SparseStereo | null>();
  private readonly assets: MixAssets;
  /** The next frame to render. */
  private frame = 0;
  private readonly musicCues: { cue: MusicCue; first: number; end: number }[];
  private nextMusic = 0;
  private musicVoices: MusicVoice[] = [];
  private readonly soundCues: {
    cue: SoundCue;
    first: number;
    end: number;
    skip: number;
    index: number;
  }[];
  private nextSound = 0;
  private soundVoices: SoundVoice[] = [];
  private readonly mediaCues: MediaEntry[];
  private gainBuffer = new Float32Array(0);
  /** One curve's gains while `fillLevel` multiplies a level's curves. */
  private levelScratch = new Float32Array(0);
  private scratch: Stereo = [new Float32Array(0), new Float32Array(0)];
  /** Whether the peaks of each track are collected (the preview's meters; the export does not). */
  private readonly metered: boolean;
  /** The sums of the tracks in the block being rendered (only while metered). */
  private buses: TrackBuses | null = null;
  private levels: RenderLevels | null = null;

  constructor(plan: MixPlan, assets: MixAssets, metered = false) {
    this.assets = assets;
    this.metered = metered;
    this.length = Math.max(0, frameAt(plan.durationMs));
    this.source = assets.music === null ? null : songSource(assets.music);
    const span = (at: number, duration: number) => ({
      first: frameAt(at),
      end: frameAt(at + duration),
    });
    this.musicCues = plan.music
      .map((cue) => ({ cue, ...span(cue.at, cue.duration) }))
      .filter((entry) => entry.end > entry.first)
      .sort((a, b) => a.first - b.first);
    this.soundCues = plan.sounds
      .map((cue, index) => {
        const sample = this.sampleOf(cue.sample);
        const first = frameAt(cue.at);
        // A loop starts from its beginning; a sample that a range cut into goes on from there. At
        // a rate other than 1 the sample is read between its frames, `rate` of them per frame.
        const rate = onceRate(cue);
        const skip =
          cue.loopUntil !== undefined
            ? 0
            : rate === 1
              ? frameAt(cue.offset ?? 0)
              : (cue.offset ?? 0) / MS_PER_FRAME;
        const left = Math.max(0, (sample?.[0].length ?? 0) - skip);
        const length = rate === 1 ? left : Math.ceil(left / rate);
        let end = cue.loopUntil === undefined ? first + length : frameAt(cue.loopUntil);
        // A gain that ends at 0 (the sound is cut off at the end of its clip) ends the cue.
        end = Math.min(end, levelEnd(cue.level));
        return { cue, first, end: length === 0 ? first : end, skip, index };
      })
      .filter((entry) => entry.end > entry.first)
      .sort((a, b) => a.first - b.first || a.index - b.index);
    this.mediaCues = plan.media
      .map((cue) => ({
        cue,
        ...span(cue.at, cue.duration),
        from: frameAt(cue.from),
        period: cue.period === undefined ? 0 : frameAt(cue.period),
      }))
      .filter((entry) => entry.end > entry.first);
  }

  /** Frames rendered so far. */
  get position(): number {
    return this.frame;
  }

  /** The cues that sound, in the order the renderer adds them up: music, then sounds, then media. */
  cueSpans(): CueSpan[] {
    const spans: CueSpan[] = [];
    for (const { cue, first, end } of this.musicCues) {
      const source = this.source;
      const stateful =
        source !== null &&
        (cue.windDown !== undefined ||
          !playsFrameForFrame(outputSpeed(cue.speed, source.sampleRate)));
      spans.push({ kind: 'music', cue, first, end, stateful });
    }
    for (const { cue, first, end } of this.soundCues) {
      const stateful = cue.loopUntil !== undefined && typeof cue.rate === 'object';
      spans.push({ kind: 'sound', cue, first, end, stateful });
    }
    for (const { cue, first, end } of this.mediaCues) {
      spans.push({ kind: 'media', cue, first, end, stateful: cue.speed !== 1 });
    }
    return spans;
  }

  /**
   * The latest frame at or before `frame`, on a multiple of `grid`, that a render can start at
   * and give the same samples from `frame` on as a render from the start: no cue whose sound
   * depends on its earlier frames is under way there.
   */
  restartFrame(frame: number, grid: number): number {
    const stateful = this.cueSpans().filter((span) => span.stateful);
    let at = Math.floor(frame / grid) * grid;
    for (;;) {
      let earliest = at;
      for (const span of stateful) {
        if (span.first < at && span.end > at) earliest = Math.min(earliest, span.first);
      }
      const back = Math.floor(earliest / grid) * grid;
      if (back >= at) return at;
      at = back;
    }
  }

  /**
   * Starts the render at `frame`, before anything is rendered; the frames from there on are the
   * same as in a render from the start. `frame` is one `restartFrame` gave.
   */
  startAt(frame: number): void {
    if (this.frame !== 0) throw new Error('A render starts at a frame before it renders any.');
    if (this.cueSpans().some((s) => s.stateful && s.first < frame && s.end > frame)) {
      throw new Error(`A render cannot start at frame ${frame}: a cue is under way that cannot.`);
    }
    this.frame = Math.min(frame, this.length);
  }

  /** The next `count` frames (fewer at the end), as a stereo pair. */
  render(count: number): [Float32Array, Float32Array] {
    const first = this.frame;
    const end = Math.min(this.length, first + Math.max(0, Math.floor(count)));
    const size = end - first;
    const out: [Float32Array, Float32Array] = [new Float32Array(size), new Float32Array(size)];
    this.levels = null;
    if (size === 0) return out;
    this.reserve(size);
    this.buses = this.metered ? new TrackBuses(size) : null;
    this.renderMusic(out, first, end);
    this.renderSounds(out, first, end);
    this.renderMedia(out, first, end);
    // Read after the mix is done: the meters only look.
    if (this.buses !== null) this.levels = this.buses.levels(out);
    this.buses = null;
    this.frame = end;
    return out;
  }

  /** The peaks of the block `render` returned last; null when not metered (or nothing was rendered). */
  get lastLevels(): RenderLevels | null {
    return this.levels;
  }

  private reserve(size: number): void {
    if (this.gainBuffer.length >= size) return;
    this.gainBuffer = new Float32Array(size);
    this.levelScratch = new Float32Array(size);
    this.scratch = [new Float32Array(size), new Float32Array(size)];
  }

  private sampleOf(key: string): Stereo | null {
    if (!this.samples.has(key)) {
      const pcm = this.assets.samples.get(key);
      this.samples.set(key, pcm === undefined || pcm instanceof SparsePcm ? null : resampled(pcm));
    }
    return this.samples.get(key) ?? null;
  }

  /** The sparse sound of `key`; null when it is a whole sound or there is none. */
  private sparseOf(key: string): SparseStereo | null {
    let found = this.sparse.get(key);
    if (found === undefined) {
      const sound: MixSound | undefined = this.assets.samples.get(key);
      found = sound instanceof SparsePcm ? new SparseStereo(sound) : null;
      this.sparse.set(key, found);
    }
    return found;
  }

  private renderMusic(out: Stereo, first: number, end: number): void {
    const source = this.source;
    while (this.nextMusic < this.musicCues.length && this.musicCues[this.nextMusic]!.first < end) {
      const entry = this.musicCues[this.nextMusic++]!;
      // A cue that is over before a render that starts in the middle of the mix sounds no more.
      if (source === null || entry.end <= first) continue;
      const voice = entry.cue.windDown
        ? windDownVoice(entry.cue, source, entry.first, entry.end)
        : steadyVoice(entry.cue, source, entry.first, entry.end, Math.max(0, first - entry.first));
      this.musicVoices.push(voice);
    }
    const { scratch, gainBuffer } = this;
    for (const voice of this.musicVoices) {
      // Voices start within the block they are added in and are rendered on from there.
      const from = Math.max(first, voice.first);
      const to = Math.min(end, voice.end);
      const count = to - from;
      if (count <= 0) continue;
      voice.render(scratch, count);
      fillLevel(voice.cue.level, from, gainBuffer, this.levelScratch, count);
      const offset = from - first;
      const bus = this.buses?.of(voice.cue.track) ?? null;
      for (let i = 0; i < count; i++) {
        const gain = gainBuffer[i]!;
        out[0][offset + i]! += scratch[0][i]! * gain;
        out[1][offset + i]! += scratch[1][i]! * gain;
        if (bus !== null) {
          bus[0][offset + i]! += scratch[0][i]! * gain;
          bus[1][offset + i]! += scratch[1][i]! * gain;
        }
      }
    }
    this.musicVoices = this.musicVoices.filter((voice) => voice.end > end);
  }

  private renderSounds(out: Stereo, first: number, end: number): void {
    while (this.nextSound < this.soundCues.length && this.soundCues[this.nextSound]!.first < end) {
      const entry = this.soundCues[this.nextSound++]!;
      // Likewise for a sound that is over when the render starts.
      if (entry.end <= first) continue;
      this.soundVoices.push({
        cue: entry.cue,
        sample: this.sampleOf(entry.cue.sample),
        first: entry.first,
        end: entry.end,
        skip: entry.skip,
        position: 0,
      });
    }
    const { gainBuffer } = this;
    for (const voice of this.soundVoices) {
      const from = Math.max(first, voice.first);
      const to = Math.min(end, voice.end);
      const count = to - from;
      if (count <= 0 || voice.sample === null) continue;
      const { cue } = voice;
      fillLevel(cue.level, from, gainBuffer, this.levelScratch, count);
      const gain = 1;
      const offset = from - first;
      const [left, right] = voice.sample;
      const bus = this.buses?.of(cue.track) ?? null;
      const rate = onceRate(cue);
      if (cue.loopUntil === undefined && rate !== 1) {
        // Resampled as it plays (cubic): the pitch follows the rate. The position follows from
        // the frame alone, so blocks of any size give the same bits.
        for (let i = 0; i < count; i++) {
          const g = gainBuffer[i]! * gain;
          const x = voice.skip + (from + i - voice.first) * rate;
          const l = cubicAt(left, x);
          const r = right === left ? l : cubicAt(right, x);
          out[0][offset + i]! += l * g;
          out[1][offset + i]! += r * g;
          if (bus !== null) {
            bus[0][offset + i]! += l * g;
            bus[1][offset + i]! += r * g;
          }
        }
      } else if (cue.loopUntil === undefined) {
        const start = from - voice.first + voice.skip;
        for (let i = 0; i < count; i++) {
          const g = gainBuffer[i]! * gain;
          out[0][offset + i]! += left[start + i]! * g;
          out[1][offset + i]! += right[start + i]! * g;
          if (bus !== null) {
            bus[0][offset + i]! += left[start + i]! * g;
            bus[1][offset + i]! += right[start + i]! * g;
          }
        }
      } else {
        this.renderLoop(voice, out, bus, offset, from, count, gain);
      }
    }
    this.soundVoices = this.soundVoices.filter((voice) => voice.end > end);
  }

  /**
   * A looping sample: repeated without gaps, at its rate (linear interpolation of the sample),
   * fading out over its last {@link LOOP_FADE_FRAMES} frames.
   */
  private renderLoop(
    voice: SoundVoice,
    out: Stereo,
    bus: Stereo | null,
    offset: number,
    from: number,
    count: number,
    gain: number,
  ): void {
    const [left, right] = voice.sample!;
    const length = left.length;
    const rate = voice.cue.rate ?? 1;
    const rates = typeof rate === 'number' ? null : this.ratesFor(rate, from, count);
    const { gainBuffer } = this;
    for (let i = 0; i < count; i++) {
      let x: number;
      if (rates === null) {
        // A steady rate: the position follows from the frame alone.
        x = ((from + i - voice.first) * (rate as number)) % length;
      } else {
        x = voice.position;
        voice.position = (voice.position + rates[i]!) % length;
      }
      const k = Math.floor(x);
      const t = x - k;
      const k1 = k + 1 === length ? 0 : k + 1;
      const fade = Math.min(1, (voice.end - (from + i)) / LOOP_FADE_FRAMES);
      const g = gainBuffer[i]! * gain * fade;
      out[0][offset + i]! += (left[k]! + (left[k1]! - left[k]!) * t) * g;
      out[1][offset + i]! += (right[k]! + (right[k1]! - right[k]!) * t) * g;
      if (bus !== null) {
        bus[0][offset + i]! += (left[k]! + (left[k1]! - left[k]!) * t) * g;
        bus[1][offset + i]! += (right[k]! + (right[k1]! - right[k]!) * t) * g;
      }
    }
  }

  private ratesFor(curve: GainCurve, from: number, count: number): Float32Array {
    const rates = new Float32Array(count);
    fillGains(curve, from, MS_PER_FRAME, rates, count);
    return rates;
  }

  /**
   * The sound of media files (a video's too): frame by frame from the clip's time, wrapping where a
   * looping video does, silent past the end of the sound.
   */
  private renderMedia(out: Stereo, first: number, end: number): void {
    const { gainBuffer } = this;
    for (const entry of this.mediaCues) {
      const from = Math.max(first, entry.first);
      const to = Math.min(end, entry.end);
      const count = to - from;
      if (count <= 0) continue;
      const sparse = this.sparseOf(entry.cue.sample);
      if (entry.cue.speed !== 1) {
        this.renderSpeed(out, entry, first, from, count);
        continue;
      }
      if (sparse !== null) {
        this.renderSparse(out, entry, sparse, first, from, count);
        continue;
      }
      const sample = this.sampleOf(entry.cue.sample);
      if (sample === null) continue;
      const [left, right] = sample;
      fillLevel(entry.cue.level, from, gainBuffer, this.levelScratch, count);
      const gain = 1;
      const offset = from - first;
      const bus = this.buses?.of(entry.cue.track) ?? null;
      for (let i = 0; i < count; i++) {
        let at = entry.from + (from + i - entry.first);
        if (entry.period > 0) at %= entry.period;
        if (at >= left.length) continue;
        const g = gainBuffer[i]! * gain;
        out[0][offset + i]! += left[at]! * g;
        out[1][offset + i]! += right[at]! * g;
        if (bus !== null) {
          bus[0][offset + i]! += left[at]! * g;
          bus[1][offset + i]! += right[at]! * g;
        }
      }
    }
  }

  /** `renderMedia` for a cue that plays its file at a speed other than 1 (see `MediaSpeedVoice`). */
  private renderSpeed(
    out: Stereo,
    entry: MediaEntry,
    first: number,
    from: number,
    count: number,
  ): void {
    const { gainBuffer } = this;
    const { cue } = entry;
    if (entry.voice === undefined) {
      const sparse = this.sparseOf(cue.sample);
      const sample = sparse === null ? this.sampleOf(cue.sample) : null;
      if (sparse === null && sample === null) return;
      const read: FrameReader =
        sparse !== null
          ? (index, into) => sparse.read(index, into)
          : (index, into) => {
              into[0] = sample![0][index]!;
              into[1] = sample![1][index]!;
            };
      const length = sparse !== null ? sparse.length : sample![0].length;
      entry.voice = new MediaSpeedVoice(
        read,
        length,
        entry.period,
        entry.from,
        cue.speed,
        cue.keepPitch,
      );
    }
    const [left, right] = entry.voice.render(from - entry.first, count);
    fillLevel(cue.level, from, gainBuffer, this.levelScratch, count);
    const offset = from - first;
    const bus = this.buses?.of(cue.track) ?? null;
    for (let i = 0; i < count; i++) {
      const g = gainBuffer[i]!;
      out[0][offset + i]! += left[i]! * g;
      out[1][offset + i]! += right[i]! * g;
      if (bus !== null) {
        bus[0][offset + i]! += left[i]! * g;
        bus[1][offset + i]! += right[i]! * g;
      }
    }
  }

  /** `renderMedia` for a sound whose windows are held in memory (`SparsePcm`). */
  private renderSparse(
    out: Stereo,
    entry: MediaEntry,
    sound: SparseStereo,
    first: number,
    from: number,
    count: number,
  ): void {
    const { gainBuffer } = this;
    fillLevel(entry.cue.level, from, gainBuffer, this.levelScratch, count);
    const offset = from - first;
    const bus = this.buses?.of(entry.cue.track) ?? null;
    const frame: [number, number] = [0, 0];
    for (let i = 0; i < count; i++) {
      let at = entry.from + (from + i - entry.first);
      if (entry.period > 0) at %= entry.period;
      if (at >= sound.length) continue;
      sound.read(at, frame);
      const g = gainBuffer[i]!;
      out[0][offset + i]! += frame[0] * g;
      out[1][offset + i]! += frame[1] * g;
      if (bus !== null) {
        bus[0][offset + i]! += frame[0] * g;
        bus[1][offset + i]! += frame[1] * g;
      }
    }
  }
}
