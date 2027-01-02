// The practice replays: a made-up player's stable replays of the sample beatmaps, aimed and timed
// by plan (a few early or late hits, a few misses), with the header the plan gives.
import { lzmaLiterals } from './lzma.ts';
import { sliderLength } from './beatmaps.ts';
import type { PlacedObject, SampleBeatmap } from './beatmaps.ts';

export interface ReplayPlan {
  readonly map: SampleBeatmap;
  readonly player: string;
  readonly mods: number;
  readonly late: readonly number[];
  readonly missed: readonly number[];
  /** Milliseconds since 1970-01-01 UTC. */
  readonly playedAt: number;
  readonly onlineScoreId: number;
}

interface Frame {
  readonly time: number;
  readonly x: number;
  readonly y: number;
  readonly keys: number;
}

const K1 = 5;
const K2 = 10;
const HIDDEN = 8;
const STABLE_VERSION = 20_251_107;

const window300 = (od: number): number => 80 - 6 * od;

function ballAt(object: PlacedObject, time: number): [number, number] {
  if (object.slider === null) return [object.x, object.y];
  const progress = Math.min(1, Math.max(0, (time - object.time) / object.slider.durationMs));
  const [ex, ey] = object.slider.end;
  const length = Math.hypot(ex - object.x, ey - object.y);
  const along = (sliderLength(object) * progress) / length;
  return [object.x + (ex - object.x) * along, object.y + (ey - object.y) * along];
}

const smooth = (t: number): number => t * t * (3 - 2 * t);

function framesOf(plan: ReplayPlan): Frame[] {
  const { objects, difficulty } = plan.map;
  const frames: Frame[] = [];
  const late = new Set(plan.late);
  const missed = new Set(plan.missed);
  let x = 256;
  let y = 300;
  let time = 0;
  let key = K2;
  const step = (to: number, at: (t: number) => [number, number], keys: (t: number) => number) => {
    while (time < to) {
      time = Math.min(to, time + (frames.length % 3 === 0 ? 17 : 16));
      [x, y] = at(time);
      frames.push({ time, x, y, keys: keys(time) });
    }
  };
  for (const [index, object] of objects.entries()) {
    const aimX = missed.has(index) ? object.x + 96 : object.x;
    const aimY = missed.has(index) ? Math.min(384, object.y + 40) : object.y;
    const press = object.time + (late.has(index) ? window300(difficulty.od) + 12 : 0);
    const arrive = press - 30;
    const leave = Math.max(time, arrive - 320);
    const fromX = x;
    const fromY = y;
    step(
      leave,
      () => [fromX, fromY],
      () => 0,
    );
    step(
      arrive,
      (t) => {
        const k = smooth((t - leave) / Math.max(1, arrive - leave));
        return [fromX + (aimX - fromX) * k, fromY + (aimY - fromY) * k];
      },
      () => 0,
    );
    step(
      press - 1,
      () => [aimX, aimY],
      () => 0,
    );
    key = key === K1 ? K2 : K1;
    const held = key;
    const release =
      object.slider === null ? press + 60 : object.time + object.slider.durationMs + 20;
    const follow = (t: number): [number, number] =>
      object.slider === null || missed.has(index) ? [aimX, aimY] : ballAt(object, t);
    step(press, follow, () => held);
    step(release, follow, (t) => (t < release ? held : 0));
    step(release + 1, follow, () => 0);
  }
  step(
    time + 500,
    () => [x, y],
    () => 0,
  );
  return frames;
}

function frameText(frames: readonly Frame[]): string {
  const entries = ['0|256|-500|0', '-1|256|-500|0'];
  let last = 0;
  for (const frame of frames) {
    const x = Math.round(frame.x * 100) / 100;
    const y = Math.round(frame.y * 100) / 100;
    entries.push(`${frame.time - last}|${x}|${y}|${frame.keys}`);
    last = frame.time;
  }
  entries.push('-12345|0|0|0');
  return entries.join(',');
}

export interface ReplayResult {
  readonly n300: number;
  readonly n100: number;
  readonly miss: number;
  readonly maxCombo: number;
  readonly score: number;
}

// Stable's ScoreV1, as https://github.com/ppy/osu/blob/master/osu.Game.Rulesets.Osu/Difficulty/OsuLegacyScoreSimulator.cs
// counts it: slider ends give 30 and combo, the slider's own judgement adds no combo.
function planResult(plan: ReplayPlan): ReplayResult {
  const { objects, difficulty } = plan.map;
  const first = objects[0]!.time;
  const drainSeconds = Math.trunc((objects.at(-1)!.time - first) / 1000);
  const density = Math.min(16, Math.max(0, (objects.length / drainSeconds) * 8));
  const stars = Math.round(((difficulty.hp + difficulty.cs + difficulty.od + density) / 38) * 5);
  const multiplier = stars * ((plan.mods & HIDDEN) !== 0 ? 1.06 : 1);
  let combo = 0;
  let maxCombo = 0;
  let score = 0;
  let n300 = 0;
  let n100 = 0;
  let miss = 0;
  const bump = (value: number): void => {
    score += value;
    combo++;
    maxCombo = Math.max(maxCombo, combo);
  };
  for (const [index, object] of objects.entries()) {
    if (plan.missed.includes(index)) {
      miss++;
      combo = 0;
      continue;
    }
    if (object.slider !== null) {
      bump(30);
      bump(30);
      score += 300 + Math.trunc(Math.max(0, combo - 1) * (12 * multiplier));
      n300++;
      continue;
    }
    const value = plan.late.includes(index) ? 100 : 300;
    if (value === 300) n300++;
    else n100++;
    score += Math.trunc(Math.max(0, combo - 1) * (Math.trunc(value / 25) * multiplier));
    bump(value);
  }
  return { n300, n100, miss, maxCombo, score };
}

class Bytes {
  private readonly parts: Uint8Array[] = [];
  private push(size: number, fill: (view: DataView) => void): void {
    const part = new Uint8Array(size);
    fill(new DataView(part.buffer));
    this.parts.push(part);
  }
  byte(value: number): void {
    this.push(1, (view) => view.setUint8(0, value));
  }
  short(value: number): void {
    this.push(2, (view) => view.setUint16(0, value, true));
  }
  int(value: number): void {
    this.push(4, (view) => view.setInt32(0, value, true));
  }
  long(value: bigint): void {
    this.push(8, (view) => view.setBigInt64(0, value, true));
  }
  raw(bytes: Uint8Array): void {
    this.parts.push(bytes);
  }
  text(value: string): void {
    const encoded = new TextEncoder().encode(value);
    this.byte(0x0b);
    let length = encoded.length;
    do {
      const low = length & 0x7f;
      length >>>= 7;
      this.byte(length > 0 ? low | 0x80 : low);
    } while (length > 0);
    this.raw(encoded);
  }
  done(): Uint8Array {
    const out = new Uint8Array(this.parts.reduce((n, part) => n + part.length, 0));
    let offset = 0;
    for (const part of this.parts) {
      out.set(part, offset);
      offset += part.length;
    }
    return out;
  }
}

/** .NET ticks at 1970-01-01 UTC. */
const UNIX_EPOCH_TICKS = 621_355_968_000_000_000n;

export function osrBytes(plan: ReplayPlan, beatmapMd5: string): Uint8Array {
  const result = planResult(plan);
  const frames = new TextEncoder().encode(frameText(framesOf(plan)));
  const out = new Bytes();
  out.byte(0);
  out.int(STABLE_VERSION);
  out.text(beatmapMd5);
  out.text(plan.player);
  out.text('');
  for (const count of [result.n300, result.n100, 0, 0, 0, result.miss]) out.short(count);
  out.int(result.score);
  out.short(result.maxCombo);
  out.byte(result.miss === 0 ? 1 : 0);
  out.int(plan.mods);
  out.text('');
  out.long(BigInt(plan.playedAt) * 10_000n + UNIX_EPOCH_TICKS);
  const compressed = lzmaLiterals(frames);
  out.int(compressed.length);
  out.raw(compressed);
  out.long(BigInt(plan.onlineScoreId));
  return out.done();
}
