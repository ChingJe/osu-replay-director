/**
 * Which times of a sound's packets are followed, with invented files: the sound is where the
 * packets really are, whatever some of the times say. Wrong times (early, late, two in a row, made
 * to rise by a muxer) and times that shake move nothing; holes, overlaps and a stream that began
 * again do; and so in files with all of them.
 */
import { describe, expect, it } from 'vitest';
import { placePackets } from '../src/media/sound-packets.ts';

const RATE = 48_000;
const MS = RATE / 1000;
/** Where the sound begins on the file's clock, so that times can be early. */
const BEGIN = 10_000 * MS;

/** The packets' sizes in samples: Opus of 2.5, 10, 20 and 60 ms, AAC, MP3 and HE-AAC. */
const SIZES = [120, 480, 960, 2880, 1024, 1152, 2048];

/** Numbers from 0 to 1, the same in every run. */
function numbers(seed: number): () => number {
  let state = seed * 7919 + 1;
  return () => {
    state = (state * 48_271) % 2_147_483_647;
    return state / 2_147_483_647;
  };
}

interface Sound {
  size: number;
  /** The step of the file's clock, in samples. */
  tick: number;
  /** Where each packet really starts, in samples. */
  truth: number[];
  /** The time the file gives each. */
  times: number[];
}

/** A sound of `count` packets of `size`, those from `at` on `ms` later (or earlier, cutting off what is there) than the ones before for each of `breaks`. */
function soundOf(
  count: number,
  size: number,
  tick: number,
  breaks: readonly { at: number; ms: number }[] = [],
): Sound {
  const times: number[] = [];
  let next = BEGIN;
  for (let i = 0; i < count; i++) {
    for (const { at, ms } of breaks) if (at === i) next += Math.round(ms * MS);
    times.push(next);
    next += size;
  }
  const truth = [...times];
  for (let i = count - 2; i >= 0; i--) truth[i] = Math.min(truth[i]!, truth[i + 1]!);
  return { size, tick, truth, times };
}

/** `sound` with its times as a muxer writes them that lets none be before the one ahead of it. */
function madeToRise(sound: Sound): Sound {
  const { tick } = sound;
  const times = sound.times.map((time) => Math.round(time / tick) * tick);
  for (let i = 1; i < times.length; i++) times[i] = Math.max(times[i]!, times[i - 1]! + tick);
  return { ...sound, times };
}

/** `sound` with the times at `at` wrong by `ms`. */
function wrong(sound: Sound, at: readonly number[], ms: number): Sound {
  return {
    ...sound,
    times: sound.times.map((time, i) => (at.includes(i) ? time + ms * MS : time)),
  };
}

/** `sound` with every time up to `ms` early or late. */
function shaken(sound: Sound, ms: number, random: () => number): Sound {
  return { ...sound, times: sound.times.map((time) => time + (random() * 2 - 1) * ms * MS) };
}

/** How far each packet is placed from where it really is, ms. */
function off({ size, tick, truth, times }: Sound): number[] {
  const rounded = times.map((time) => Math.round(time / tick) * tick);
  const { starts, later } = placePackets({
    times: rounded,
    samples: new Uint32Array(times.length).fill(size),
    lastSamples: 0,
    sampleRate: RATE,
    tick,
  });
  expect(starts.every((start, i) => i === 0 || start >= starts[i - 1]!)).toBe(true);
  return truth.map((at, i) => Math.abs(rounded[0]! + later + starts[i]! - at) / MS);
}

/** The most that a time may be off before it is followed: 10 ms and a step of the clock. */
const SLACK = 11.01;

/** Every size of packet, on a clock of samples and on one of milliseconds. */
const KINDS = SIZES.flatMap((size) => [1, MS].map((tick) => ({ size, tick })));

describe('the times of packets that are followed', () => {
  it('are not those of one packet, or of two in a row, that are wrong', () => {
    for (const { size, tick } of KINDS) {
      const right = soundOf(2000, size, tick);
      for (const ms of [-9000, -3000, -60, -12, 12, 15, 60, 3000, 60_000]) {
        for (const at of [[0], [1], [700], [700, 701], [700, 702], [1998, 1999], [1999]]) {
          // The first packet early is a packet before a hole for all that the times say.
          if (at[0] === 0 && ms < 0) continue;
          const sound = wrong(right, at, ms);
          const name = `${size} samples, ${at.join(' and ')} by ${ms} ms`;
          expect(Math.max(...off(sound)), name).toBeLessThan(1.01);
          const risen = madeToRise(sound);
          // A first packet so late that the times never come back to the right ones.
          if (at[0] === 0 && risen.times.at(-1)! - right.times.at(-1)! > MS) continue;
          expect(Math.max(...off(risen)), `${name}, made to rise`).toBeLessThan(SLACK);
        }
      }
    }
  });

  it('are not those of two packets in a row that are wrong each in its own way', () => {
    const random = numbers(1);
    for (const { size, tick } of KINDS) {
      for (let i = 0; i < 20; i++) {
        const by = (): number => (random() - 0.5) * 8000;
        const sound = wrong(wrong(soundOf(1500, size, tick), [600], by()), [601], by());
        expect(Math.max(...off(sound))).toBeLessThan(1.01);
        expect(Math.max(...off(madeToRise(sound)))).toBeLessThan(1.01);
      }
    }
  });

  it('are not those that shake, however long the sound is', () => {
    const random = numbers(2);
    for (const ms of [5, 9, 12, 15, 20]) {
      const sound = shaken(soundOf(60_000, 960, MS), ms, random);
      expect(Math.max(...off(sound)), `${ms} ms`).toBeLessThan(SLACK);
      expect(Math.max(...off(madeToRise(sound))), `${ms} ms, made to rise`).toBeLessThan(SLACK);
    }
    for (const { size, tick } of KINDS) {
      const sound = shaken(soundOf(5000, size, tick), 15, random);
      expect(Math.max(...off(sound)), `${size} samples`).toBeLessThan(SLACK);
    }
  });

  it('are those after holes and overlaps, wrong ones among them or not', () => {
    const random = numbers(3);
    for (const { size, tick } of KINDS) {
      for (let round = 0; round < 12; round++) {
        const breaks = [500, 900, 1300, 1700].map((at) => ({
          at: at + Math.round(random() * 100),
          ms: random() < 0.6 ? 15 + random() * 5000 : -15 - random() * 300,
        }));
        const sound = soundOf(2200, size, tick, breaks);
        // The first packet of an overlap has no time of its own when it is that of the one before.
        expect(off(sound).filter((ms) => ms > SLACK).length).toBeLessThanOrEqual(1);
        const some = [250, 750, 1150, 1550, 2100];
        const mixed = wrong(sound, some, (random() - 0.5) * 6000);
        expect(off(mixed).filter((ms) => ms > SLACK).length).toBeLessThanOrEqual(1);
      }
    }
  });

  it('are those after a hole or an overlap with one or two wrong times right beside it', () => {
    for (const { size, tick } of KINDS) {
      for (const gap of [156, -300]) {
        const sound = soundOf(2000, size, tick, [{ at: 700, ms: gap }]);
        // Where the break is can be a packet or two out; what an overlap replaces goes with it.
        const from = 697 - Math.ceil((Math.max(0, -gap) * MS) / size);
        for (const ms of [-3000, 3000]) {
          for (const at of [[699], [698, 699], [699, 700], [700], [700, 701]]) {
            const far = off(wrong(sound, at, ms));
            far.fill(0, from, 703);
            const name = `${size} samples, ${gap} ms, ${at.join(' and ')} by ${ms} ms`;
            expect(Math.max(...far), name).toBeLessThan(SLACK);
          }
        }
      }
    }
  });

  it('are those after a hole in a sound whose times shake, as near as the shaking lets tell', () => {
    const random = numbers(4);
    for (const { size, tick } of KINDS) {
      for (const ms of [12, 20]) {
        const breaks = [
          { at: 700, ms: 2000 },
          { at: 1400, ms: 300 },
        ];
        const sound = wrong(
          shaken(soundOf(2200, size, tick, breaks), ms, random),
          [350, 1050],
          900,
        );
        const far = off(sound);
        // Next to a hole a packet can be nearer to the other side of it.
        for (const { at } of breaks) far.fill(0, at - 3, at + 3);
        expect(Math.max(...far), `${size} samples, ${ms} ms`).toBeLessThan(SLACK + ms);
      }
    }
  });

  it('are those of every packet of a sound that lost many, or whose silence was not sent', () => {
    for (const { size, tick } of KINDS.filter((kind) => kind.size >= 960)) {
      const lost = Array.from({ length: 300 }, (_, i) => ({ at: 5 + i * 3, ms: size / MS }));
      const silent = Array.from({ length: 50 }, (_, i) => ({ at: 400 + i, ms: 380 }));
      for (const breaks of [lost, silent]) {
        // The last packets before the sound goes on may be early: they are few and all but silent.
        const far = off(soundOf(1000, size, tick, breaks));
        expect(far.filter((ms) => ms > SLACK).length).toBeLessThanOrEqual(2);
      }
    }
  });

  it('are those of a clock that runs a little faster or slower than the sound', () => {
    for (const { size, tick } of KINDS) {
      for (const rate of [1.0001, 0.9999, 1.001, 0.999]) {
        const { truth } = soundOf(8000, size, tick);
        const times = truth.map((at) => at * rate);
        expect(Math.max(...off({ size, tick, truth: times, times }))).toBeLessThan(SLACK + 1);
      }
    }
  });

  it('say nothing of the sound before them in a stream that began again', () => {
    const random = numbers(5);
    for (const { size, tick } of KINDS) {
      const { truth } = soundOf(3000, size, tick, [{ at: 2500, ms: 700 }]);
      // From packet 1500 on the clock is at the start again.
      const back = truth[1500]! - BEGIN;
      const times = truth.map((at, i) => (i < 1500 ? at : at - back));
      const sound = { size, tick, truth, times };
      expect(Math.max(...off(sound))).toBeLessThan(SLACK);
      const mixed = wrong(shaken(sound, 4, random), [800, 2000], -500);
      expect(Math.max(...off(mixed))).toBeLessThan(SLACK + 4);
    }
  });

  it('are left when the file goes back to the clock it had before', () => {
    for (const { size, tick } of KINDS) {
      for (const ms of [-60_000, -4000, 4000, 60_000]) {
        const run = Array.from({ length: 200 }, (_, i) => 900 + i);
        const far = off(wrong(soundOf(2000, size, tick), run, ms));
        expect(Math.max(...far.slice(0, 700), ...far.slice(1100)), `${ms} ms`).toBeLessThan(1.01);
      }
    }
  });
});
