/**
 * Randomized, seeded sequences against `PreviewStream`: edits that cross in, seeks, loops, pauses,
 * starved reads, bursts of edits, and gains that are told early, late, or only as a guess. Every
 * project's sound is a stereo tone (left a cosine, right a sine) at its own whole number of
 * kilohertz, made so that it is at the same level at its true gain, so that the energy of every
 * millisecond of output is exact and two projects' sounds do not add up across a millisecond.
 * What is checked is what the ear would hear of a wrong gain: a stretch louder than the level
 * every project is made for, a stretch far quieter in a measured world, and a jump up in a stretch
 * where nothing crosses.
 */
import { describe, expect, it } from 'vitest';
import { PreviewStream, SEAM_FRAMES } from '../src/studio/preview/preview-stream.ts';
import type { Chunk, JoinMode } from '../src/studio/preview/preview-stream.ts';

/** The frames of a millisecond, the tone's level at the true gain per channel, and that level in dB. */
const MS = 48;
const AMP = 0.1;
const TARGET_DB = 10 * Math.log10((AMP * AMP) / 2);
const KILOHERTZ = [1, 2, 3, 4, 6, 12];

function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The parts of the stream the sequences look into to know where a crossing is. */
interface Inside {
  readIndex: number;
  writeIndex: number;
  gain: number;
  indexOf(video: number): number | null;
  videoAt(index: number): number | null;
  labelAt(index: number): { mix: number } | null;
}

interface Project {
  id: number;
  gain: number;
  kilohertz: number;
  amplitude: number;
}

type World = 'measured' | 'guessed';
type Told = { guessDb: number | null; delay: number };
type Action =
  | { t: 'read'; n: number }
  | { t: 'starve'; n: number }
  | { t: 'toggle' }
  | ({ t: 'splice'; fresh: boolean; lead: number; len: number; db: number; khz: number } & Told)
  | ({ t: 'seek'; fresh: boolean; to: number; len: number; db: number; khz: number } & Told)
  | ({ t: 'loop'; fresh: boolean; back: number; len: number; db: number; khz: number } & Told);

function generate(
  seed: number,
  world: World,
): { actions: Action[]; feedLow: number; chunk: number; latency: number } {
  const r = random(seed);
  const int = (a: number, b: number): number => a + Math.floor(r() * (b - a + 1));
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
  const told = (): Told =>
    world === 'measured'
      ? { guessDb: null, delay: -1 }
      : {
          // A guess at or below the true gain, told first, and the measure later or never.
          guessDb: r() < 0.3 ? 0 : 12 * r(),
          delay: r() < 0.15 ? -1 : r() < 0.1 ? 1e9 : int(0, 40),
        };
  const project = () => ({ db: -10 + 20 * r(), khz: pick(KILOHERTZ), ...told() });
  const actions: Action[] = [];
  const steps = int(60, 160);
  for (let i = 0; i < steps; i++) {
    const x = r();
    if (x < 0.55) actions.push({ t: 'read', n: int(64, 1024) });
    else if (x < 0.68) {
      actions.push({
        t: 'splice',
        fresh: true,
        lead: int(-1500, 25000),
        len: int(480, 8000),
        ...project(),
      });
    } else if (x < 0.72) {
      // A burst of edits one after the other, a few frames to some thousands apart.
      const count = r() < 0.15 ? int(18, 30) : int(2, 8);
      const lead = int(0, 20000);
      const apart = int(20, 2000);
      for (let j = 0; j < count; j++) {
        actions.push({
          t: 'splice',
          fresh: true,
          lead: lead + j * apart,
          len: int(480, 6000),
          ...project(),
        });
        actions.push({ t: 'read', n: int(1, 100) });
      }
    } else if (x < 0.77) {
      actions.push({
        t: 'seek',
        fresh: r() < 0.5,
        to: int(0, 2_000_000),
        len: int(480, 8000),
        ...project(),
      });
    } else if (x < 0.8) {
      actions.push({
        t: 'loop',
        fresh: r() < 0.2,
        back: int(2000, 60000),
        len: int(480, 8000),
        ...project(),
      });
    } else if (x < 0.85) actions.push({ t: 'toggle' });
    else if (x < 0.87) actions.push({ t: 'starve', n: int(64, 2048) });
    else actions.push({ t: 'read', n: int(1, 4096) });
  }
  return {
    actions,
    feedLow: int(2000, 30000),
    chunk: int(512, 4096),
    latency: r() < 0.5 ? 0 : int(0, 2048),
  };
}

/** What was played, frame by frame, and how each frame is classed. */
interface Record {
  energy: Float64Array;
  /** 1 when the frame is sound, at the full gain of playing (not in a pause's ramp). */
  full: Uint8Array;
  /** 1 when the frame is in a crossing or a seek's ramp. */
  crossing: Uint8Array;
  /** 1 when the frame is in a seek's ramp, or in the ramp that follows a stretch of silence. */
  fade: Uint8Array;
  count: number;
  finite: boolean;
}

function run(seed: number, world: World, ring: number | null): Record {
  const plan = generate(seed, world);
  const stream = ring === null ? new PreviewStream() : new PreviewStream(ring);
  const inside = stream as unknown as Inside;
  stream.setLatency(plan.latency);
  const r = random(seed ^ 0x9e3779b9);
  const projects = new Map<number, Project>();
  const add = (db: number, khz: number): number => {
    const id = projects.size + 1;
    const gain = 10 ** (db / 20);
    projects.set(id, { id, gain, kilohertz: khz, amplitude: AMP / gain });
    return id;
  };
  const tone = (
    p: Project,
    from: number,
    n: number,
  ): { left: Float32Array; right: Float32Array } => {
    const left = new Float32Array(n);
    const right = new Float32Array(n);
    const w = (2 * Math.PI * p.kilohertz) / MS;
    for (let i = 0; i < n; i++) {
      const phase = w * ((from + i) % 48_000);
      left[i] = p.amplitude * Math.cos(phase);
      right[i] = p.amplitude * Math.sin(phase);
    }
    return { left, right };
  };

  const cap = 1 << 22;
  const out: Record = {
    energy: new Float64Array(cap),
    full: new Uint8Array(cap),
    crossing: new Uint8Array(cap),
    fade: new Uint8Array(cap),
    count: 0,
    finite: true,
  };
  // Where crossings and ramps are in the ring, from what was pushed, as the stream cuts it.
  type Span = { start: number; end: number; kind: 'cross' | 'fade' };
  let spans: Span[] = [];
  const cut = (index: number): void => {
    spans = spans
      .map((s) => ({ ...s, end: Math.min(s.end, index) }))
      .filter((s) => s.end > s.start);
  };
  const feeder = { mix: 0, next: 0 };
  let generation = 1;
  let playing = true;
  let reads = 0;
  const waiting: { at: number; mix: number }[] = [];

  const push = (chunk: Chunk): boolean => {
    const frames = chunk.left.length;
    const before = { read: inside.readIndex, write: inside.writeIndex };
    let mode: JoinMode = chunk.mode;
    if (mode === 'splice') {
      let start = inside.indexOf(chunk.video);
      if (start === null) mode = 'seek';
      else {
        let skip = 0;
        if (start < before.read) {
          skip = before.read - start;
          start = before.read;
        }
        if (skip >= frames) {
          stream.push(chunk);
          return false;
        }
        const length = Math.min(SEAM_FRAMES, before.write - start, frames - skip);
        cut(start + length);
        spans.push({ start, end: start + length, kind: 'cross' });
      }
    }
    if (mode === 'seek') {
      const audible = playing && inside.gain > 0 && before.write > before.read;
      let end = before.read;
      if (audible) {
        end = Math.min(before.write, before.read + SEAM_FRAMES);
        cut(end);
        spans.push({ start: before.read, end, kind: 'fade' });
      } else cut(before.read);
      if (playing || inside.gain > 0)
        spans.push({ start: end, end: end + SEAM_FRAMES, kind: 'fade' });
    }
    if (mode === 'loop') {
      const length = Math.min(SEAM_FRAMES, before.write - before.read, frames);
      spans.push({ start: before.write - length, end: before.write, kind: 'cross' });
    }
    stream.push(chunk);
    return true;
  };

  const first = add(-10 + 20 * r(), KILOHERTZ[Math.floor(r() * KILOHERTZ.length)]!);
  stream.setNormalization(projects.get(first)!.gain, true, first, true);
  feeder.mix = first;
  stream.setPlaying(true);
  const left = new Float32Array(4096);
  const right = new Float32Array(4096);
  const feed = (low: number): void => {
    for (let guard = 0; stream.buffered < low && guard < 64; guard++) {
      const t = tone(projects.get(feeder.mix)!, feeder.next, plan.chunk);
      push({
        gen: generation,
        mix: feeder.mix,
        video: feeder.next,
        left: t.left,
        right: t.right,
        mode: 'append',
      });
      feeder.next += plan.chunk;
    }
  };
  const tell = (id: number, a: Told): void => {
    const p = projects.get(id)!;
    if (a.delay === -1) stream.setNormalization(p.gain, true, id, true);
    else {
      if (a.guessDb !== null)
        stream.setNormalization(p.gain * 10 ** (-a.guessDb / 20), true, id, false);
      if (a.delay < 1e9) waiting.push({ at: reads + a.delay, mix: id });
    }
  };
  const read = (n: number): void => {
    for (let i = waiting.length - 1; i >= 0; i--) {
      if (waiting[i]!.at <= reads) {
        const { mix } = waiting.splice(i, 1)[0]!;
        stream.setNormalization(projects.get(mix)!.gain, true, mix, true);
      }
    }
    reads++;
    const from = inside.readIndex;
    spans = spans.filter((s) => s.end > from);
    let pause = inside.gain;
    const played = stream.read(left, right, n);
    for (let i = 0; i < n; i++) {
      const target = playing ? 1 : 0;
      pause =
        pause < target
          ? Math.min(target, pause + 1 / SEAM_FRAMES)
          : Math.max(target, pause - 1 / SEAM_FRAMES);
      const o = out.count + i;
      if (!Number.isFinite(left[i]!) || !Number.isFinite(right[i]!)) out.finite = false;
      out.energy[o] = (left[i]! ** 2 + right[i]! ** 2) / 2;
      if (i < played) {
        out.full[o] = pause >= 1 ? 1 : 0;
        for (const s of spans) {
          if (from + i >= s.start && from + i < s.end) {
            if (s.kind === 'cross') out.crossing[o] = 1;
            else out.fade[o] = 1;
          }
        }
      } else if (playing) pause = 0;
    }
    out.count += n;
  };

  for (const a of plan.actions) {
    switch (a.t) {
      case 'read':
        feed(ring === null ? plan.feedLow : Math.min(plan.feedLow, ring - 8192));
        read(a.n);
        break;
      case 'starve':
        read(a.n);
        break;
      case 'toggle':
        playing = !playing;
        stream.setPlaying(playing);
        break;
      case 'splice': {
        const here = inside.videoAt(inside.readIndex);
        if (here === null || here + a.lead < 0) break;
        const id = a.fresh ? add(a.db, a.khz) : feeder.mix;
        if (a.fresh) tell(id, a);
        const t = tone(projects.get(id)!, here + a.lead, a.len);
        if (
          push({
            gen: generation,
            mix: id,
            video: here + a.lead,
            left: t.left,
            right: t.right,
            mode: 'splice',
          })
        ) {
          feeder.mix = id;
          feeder.next = here + a.lead + a.len;
        }
        break;
      }
      case 'seek': {
        const id = a.fresh ? add(a.db, a.khz) : feeder.mix;
        if (a.fresh) tell(id, a);
        generation++;
        const t = tone(projects.get(id)!, a.to, a.len);
        push({ gen: generation, mix: id, video: a.to, left: t.left, right: t.right, mode: 'seek' });
        feeder.mix = id;
        feeder.next = a.to + a.len;
        break;
      }
      case 'loop': {
        const id = a.fresh ? add(a.db, a.khz) : feeder.mix;
        if (a.fresh) tell(id, a);
        let start = Math.max(0, feeder.next - a.back);
        // A loop crosses two sounds over in equal power, which is flat only when they are not
        // the same wave: a tone of the same frequency as the one it joins starts a quarter turn on.
        const length = Math.min(SEAM_FRAMES, stream.buffered, a.len);
        const tail = length > 0 ? inside.labelAt(inside.writeIndex - length) : null;
        const tailVideo = length > 0 ? inside.videoAt(inside.writeIndex - length) : null;
        const khz = projects.get(id)!.kilohertz;
        if (tail !== null && tailVideo !== null && projects.get(tail.mix)!.kilohertz === khz) {
          const period = MS / khz;
          const behind = (((start - tailVideo - MS / 4 / khz) % period) + period) % period;
          start -= behind;
          if (start < 0) start += period * Math.ceil(-start / period);
        }
        const t = tone(projects.get(id)!, start, a.len);
        push({
          gen: generation,
          mix: id,
          video: start,
          left: t.left,
          right: t.right,
          mode: 'loop',
        });
        feeder.mix = id;
        feeder.next = start + a.len;
        break;
      }
    }
  }
  return out;
}

/** The loudest and the quietest millisecond played at the full gain outside crossings and ramps, and the largest jump up there. */
function judge(rec: Record): { loudest: number; quietest: number; jump: number } {
  const total = new Float64Array(rec.count + 1);
  const full = new Int32Array(rec.count + 1);
  const touched = new Int32Array(rec.count + 1);
  for (let i = 0; i < rec.count; i++) {
    total[i + 1] = total[i]! + rec.energy[i]!;
    full[i + 1] = full[i]! + rec.full[i]!;
    touched[i + 1] = touched[i]! + (rec.crossing[i]! | rec.fade[i]!);
  }
  const level = (o: number): number => 10 * Math.log10((total[o + MS]! - total[o]!) / MS + 1e-15);
  const solo = (o: number): boolean =>
    full[o + MS]! - full[o]! === MS &&
    touched[o + MS]! - touched[o]! === 0 &&
    // The ramp of a crossing or a seek has just ended, or sound has just come back from silence.
    (o < SEAM_FRAMES ||
      (touched[o]! - touched[o - SEAM_FRAMES]! === 0 &&
        full[o]! - full[o - SEAM_FRAMES]! === SEAM_FRAMES));
  let loudest = -Infinity;
  let quietest = Infinity;
  let jump = 0;
  for (let o = 0; o + MS <= rec.count; o += 4) {
    loudest = Math.max(loudest, level(o));
    if (solo(o)) {
      quietest = Math.min(quietest, level(o));
      if (o >= MS && solo(o - MS)) jump = Math.max(jump, level(o) - level(o - MS));
    }
  }
  return { loudest, quietest, jump };
}

describe('randomized sequences of edits, seeks, loops, pauses and gains', () => {
  const cases: [string, World, number | null, number][] = [
    ['measured gains', 'measured', null, 100],
    ['guessed gains, measured later', 'guessed', null, 100],
    ['a small ring', 'measured', 16_384, 40],
    ['a small ring, guessed gains', 'guessed', 16_384, 40],
  ];
  for (const [name, world, ring, seeds] of cases) {
    it(`never plays a wrong gain, with ${name}`, () => {
      for (let seed = 1; seed <= seeds; seed++) {
        const rec = run(seed, world, ring);
        const why = `seed ${seed}`;
        expect(rec.finite, why).toBe(true);
        const { loudest, quietest, jump } = judge(rec);
        // No project is louder than the level it is made for (a guess is never above its true gain).
        expect(loudest, why).toBeLessThan(TARGET_DB + 1);
        // No jump up of more than a few dB where nothing crosses.
        expect(jump, why).toBeLessThan(3);
        // With every gain told in time, every stretch where nothing crosses is at that level.
        if (world === 'measured') expect(quietest, why).toBeGreaterThan(TARGET_DB - 4);
      }
    });
  }
});
