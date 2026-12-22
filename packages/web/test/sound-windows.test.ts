/**
 * The windows of a sound track: where each starts, the samples dropped for a codec's delay, the
 * silence before a track that starts late, the packets a decoder is started at (the preroll), and
 * that a window is the same whatever was decoded before it. A fake decoder stands for
 * WebCodecs: each packet decodes to `PACKET` samples whose value is the packet's number, so a
 * sample says which packet it came from and where.
 */
import { describe, expect, it } from 'vitest';
import { writeMediaIndex } from '../../core/src/media/index-file/file.ts';
import { FLAG_KEY } from '../../core/src/media/index-file/format.ts';
import { WINDOW_FRAMES } from '../src/render/media/sparse-pcm.ts';
import { SoundWindows, pcmSamples } from '../src/render/media/sound-windows.ts';
import type { CodecMaker } from '../src/render/media/sound-windows.ts';
import { mediaMemory } from '../src/render/media/media-memory.ts';
import { windowCache } from '../src/render/media/window-cache.ts';
import { openWritten } from './media-memory.ts';
import { nextTurn } from '../../../test-support/timing.ts';

const PACKET = 1024;
const RATE = 48_000;

interface Made {
  fed: number[][];
  make: CodecMaker;
}

/** A decoder whose packets (of `PACKET` samples, valued by their number) are the file's bytes: one byte each, the number mod 256 and a 4-byte index. */
function fake(
  options: {
    /** Gives nothing for its first packet, and for each later one the samples that end at its number (a Vorbis decoder). */
    overlap?: boolean;
    rate?: number;
    channels?: number;
    /** Gives this many samples fewer for each packet. */
    short?: number;
  } = {},
): Made {
  const fed: number[][] = [];
  const make: CodecMaker = (_track, output) => {
    const run: number[] = [];
    fed.push(run);
    return {
      decode: ({ data }) => {
        const number = new DataView(data.buffer, data.byteOffset, 4).getUint32(0);
        run.push(number);
        const samples = options.overlap === true ? (run.length === 1 ? 0 : PACKET) : PACKET;
        const value = options.overlap === true ? number - 1 : number;
        output(
          Array.from({ length: options.channels ?? 1 }, () =>
            new Float32Array(samples - (options.short ?? 0)).fill(value),
          ),
          options.rate ?? RATE,
        );
      },
      flush: async () => {},
      close: () => {},
    };
  };
  return { fed, make };
}

/** A file of `packets` packets of 4 bytes (their numbers) and the index of its one sound track. */
async function file(options: {
  packets: number;
  priming?: number;
  startUs?: number;
  codec?: 'aac' | 'flac' | 'opus' | 'vorbis' | 'mp3';
  outputFrames?: number;
  /** Where each packet starts (one after the other by default). */
  times?: number[];
}) {
  const { packets } = options;
  // The first packet of a Vorbis track gives nothing: the second starts where it does.
  const before = options.codec === 'vorbis' ? 1 : 0;
  const times =
    options.times ?? Array.from({ length: packets }, (_, i) => Math.max(0, i - before) * PACKET);
  const media = new Uint8Array(packets * 4);
  const view = new DataView(media.buffer);
  for (let i = 0; i < packets; i++) view.setUint32(i * 4, i);
  const parts = writeMediaIndex({
    key: 'f'.repeat(64),
    fileBytes: media.length,
    fingerprint: 'x',
    video: null,
    sounds: [
      {
        codec: options.codec ?? 'aac',
        codecString: 'mp4a.40.2',
        description: null,
        sampleRate: RATE,
        channels: 1,
        primingFrames: options.priming ?? 0,
        startUs: options.startUs ?? 0,
        outputFrames: options.outputFrames ?? packets * PACKET,
        prerollUs: 0,
        pcm: null,
        index: 0,
        table: {
          offsets: Array.from({ length: packets }, (_, i) => i * 4),
          sizes: Array.from({ length: packets }, () => 4),
          times,
          samples: times.map((_, i) => (options.codec === 'vorbis' && i === 0 ? 0 : PACKET)),
          flags: new Uint8Array(packets).fill(FLAG_KEY),
        },
      },
    ],
  });
  return openWritten(parts, media);
}

const PER_WINDOW = WINDOW_FRAMES / PACKET;

describe('sound windows', () => {
  it('hold the track from its first sample, window after window', async () => {
    const opened = await file({ packets: PER_WINDOW * 2 + 5 });
    const { make } = fake();
    const windows = new SoundWindows(opened, 0, make);
    expect(windows.windows).toBe(3);
    const first = (await windows.window(0))!;
    expect(first.first).toBe(0);
    expect(first.channels[0]!.length).toBe(WINDOW_FRAMES);
    expect(first.channels[0]![0]).toBe(0);
    expect(first.channels[0]![PACKET * 3 + 7]).toBe(3);
    const second = (await windows.window(1))!;
    expect(second.first).toBe(WINDOW_FRAMES);
    expect(second.channels[0]![0]).toBe(PER_WINDOW);
    const last = (await windows.window(2))!;
    expect(last.channels[0]!.length).toBe(5 * PACKET);
    expect(last.channels[0]!.at(-1)).toBe(PER_WINDOW * 2 + 4);
    expect(await windows.window(3)).toBeNull();
  });

  it('are the same whatever was decoded before them', async () => {
    const opened = await file({ packets: PER_WINDOW * 3 });
    const a = new SoundWindows(opened, 0, fake().make);
    const b = new SoundWindows(opened, 0, fake().make);
    await a.window(0);
    await a.window(1);
    const viaA = (await a.window(2))!;
    const viaB = (await b.window(2))!;
    expect([...viaA.channels[0]!]).toEqual([...viaB.channels[0]!]);
  });

  it('start the decoder two packets before the first sample they keep (AAC), and at the start for the first', async () => {
    const opened = await file({ packets: PER_WINDOW * 2 });
    const made = fake();
    const windows = new SoundWindows(opened, 0, made.make);
    await windows.window(0);
    expect(made.fed[0]![0]).toBe(0);
    await windows.window(1);
    expect(made.fed[1]![0]).toBe(PER_WINDOW - 2);
    // What is decoded stops where the window ends.
    expect(made.fed[1]!.at(-1)).toBe(PER_WINDOW * 2 - 1);
    expect(made.fed[0]!.at(-1)).toBe(PER_WINDOW - 1);
  });

  it('start MP3 far enough back for its bit reservoir (511 bytes), and Opus a second back', async () => {
    const mp3 = await file({ packets: PER_WINDOW * 2, codec: 'mp3' });
    const made = fake();
    await new SoundWindows(mp3, 0, made.make).window(1);
    // The packets are 4 bytes: 128 of them hold the 511 bytes, and two more are the overlap.
    expect(made.fed[0]![0]).toBe(PER_WINDOW - 128 - 2);
    const opus = await file({ packets: PER_WINDOW * 2, codec: 'opus' });
    const again = fake();
    await new SoundWindows(opus, 0, again.make).window(1);
    expect(again.fed[0]![0]).toBe(PER_WINDOW - Math.ceil(RATE / PACKET));
  });

  it('drop the codec delay, so the track plays from its first kept sample', async () => {
    const opened = await file({ packets: 8, priming: 1500 });
    const windows = new SoundWindows(opened, 0, fake().make);
    const window = (await windows.window(0))!;
    // The first kept sample is the decoder's 1500th: in packet 1, 476 samples in.
    expect(window.channels[0]![0]).toBe(1);
    expect(window.channels[0]![PACKET - (1500 % PACKET)]).toBe(2);
    expect(window.channels[0]!.length).toBe(8 * PACKET - 1500);
  });

  it('start a track that the file starts after time 0 with silence, and cut one the file starts before it', async () => {
    const late = await file({ packets: 4, startUs: 10_000 });
    const lateWindow = (await new SoundWindows(late, 0, fake().make).window(0))!;
    const gap = Math.round((10_000 * RATE) / 1e6);
    expect(lateWindow.channels[0]!.slice(0, gap).every((value) => value === 0)).toBe(true);
    expect(lateWindow.channels[0]![gap]).toBe(0);
    expect(lateWindow.channels[0]![gap + PACKET]).toBe(1);
    const early = await file({ packets: 4, startUs: -21_333 });
    const earlyWindow = (await new SoundWindows(early, 0, fake().make).window(0))!;
    // 1024 samples before time 0 are cut: the window starts in the second packet.
    expect(earlyWindow.channels[0]![0]).toBe(1);
    expect(earlyWindow.channels[0]!.length).toBe(3 * PACKET);
  });
});

describe('sound windows of a codec whose first packet gives nothing (Vorbis)', () => {
  it('are whole, the packet the decoder starts at giving nothing', async () => {
    // The first packet gives nothing, so the sound ends where the last packet's output does.
    const opened = await file({
      packets: PER_WINDOW * 3 + 1,
      codec: 'vorbis',
      outputFrames: PER_WINDOW * 3 * PACKET,
    });
    const windows = new SoundWindows(opened, 0, fake({ overlap: true }).make);
    for (let w = 0; w < 3; w++) {
      const window = (await windows.window(w))!;
      const samples = window.channels[0]!;
      expect(samples.length).toBe(WINDOW_FRAMES);
      // Sample s is in the packet that ends at the next multiple of PACKET after it.
      for (const at of [0, 1, PACKET - 1, PACKET, WINDOW_FRAMES - PACKET, WINDOW_FRAMES - 1]) {
        expect(samples[at]).toBe(Math.floor((w * WINDOW_FRAMES + at) / PACKET));
      }
    }
  });
});

describe('sound windows of a Vorbis track too short for a preroll', () => {
  it('give the sound of a track of two packets', async () => {
    // The first packet gives nothing and the second gives all of it.
    const opened = await file({ packets: 2, codec: 'vorbis', outputFrames: PACKET });
    const window = (await new SoundWindows(opened, 0, fake({ overlap: true }).make).window(0))!;
    expect(window.channels[0]!.length).toBe(PACKET);
    expect(window.channels[0]!.every((value) => value === 0)).toBe(true);
    // A track whose window ends inside the first packet still feeds a second one for its output.
    const short = await file({ packets: 3, codec: 'vorbis', outputFrames: PACKET / 2 });
    const made = fake({ overlap: true });
    const half = (await new SoundWindows(short, 0, made.make).window(0))!;
    expect(half.channels[0]!.length).toBe(PACKET / 2);
    expect(made.fed[0]).toEqual([0, 1]);
  });
});

describe('sound windows of a track whose packets do not follow one another', () => {
  /** Where `packets` packets start, each `gaps` entry moving the packet of its number and all after it by that many samples. */
  const startsWith = (packets: number, gaps: Record<number, number>): number[] => {
    let moved = 0;
    return Array.from({ length: packets }, (_, i) => {
      moved += gaps[i] ?? 0;
      return moved + i * PACKET;
    });
  };

  it('are silent in a hole and hold the packets after it at their place', async () => {
    // A hole of 5000 samples in the first window, and one of two and a half windows.
    const times = startsWith(PER_WINDOW * 2, {
      10: 5000,
      [PER_WINDOW]: WINDOW_FRAMES * 2.5,
    });
    const packets = times.length;
    const outputFrames = times.at(-1)! + PACKET;
    const opened = await file({ packets, times, outputFrames });
    const windows = new SoundWindows(opened, 0, fake().make);
    const all = new Float32Array(outputFrames).fill(Number.NaN);
    for (let w = 0; w < windows.windows; w++) {
      const window = (await windows.window(w))!;
      all.set(window.channels[0]!, window.first);
    }
    const expected = new Float32Array(outputFrames);
    for (const [i, at] of times.entries()) expected.fill(i, at, at + PACKET);
    expect(Buffer.from(all.buffer).equals(Buffer.from(expected.buffer))).toBe(true);
  });

  it('hold the later packet where two overlap', async () => {
    const times = startsWith(20, { 10: -300 });
    const opened = await file({ packets: 20, times, outputFrames: times.at(-1)! + PACKET });
    const samples = (await new SoundWindows(opened, 0, fake().make).window(0))!.channels[0]!;
    expect(samples[times[10]! - 1]).toBe(9);
    expect(samples[times[10]!]).toBe(10);
    expect(samples[times[11]! - 1]).toBe(10);
  });

  it('leave the hole of a Vorbis track silent too, and start its decoder before it', async () => {
    // Packet 0 gives nothing, packets 1 to 4 follow one another, and packet 5 comes 3000 samples late.
    const times = [0, 0, PACKET, 2 * PACKET, 3 * PACKET, 4 * PACKET + 3000];
    const outputFrames = times.at(-1)! + PACKET;
    const opened = await file({ packets: 6, times, codec: 'vorbis', outputFrames });
    const made = fake({ overlap: true });
    const windows = new SoundWindows(opened, 0, made.make);
    const { channels } = await windows.range(0, times[5]! - 10, times[5]! + 10);
    expect([...channels[0]!.subarray(times[5]! - 10)]).toEqual([
      ...new Array<number>(10).fill(0),
      ...new Array<number>(10).fill(4),
    ]);
    expect(made.fed[0]).toEqual([2, 3, 4, 5]);
  });

  it('count the second an Opus decoder hears before a window in sound, not in the hole', async () => {
    const times = startsWith(PER_WINDOW + 8, { [PER_WINDOW]: 2 * RATE });
    const opened = await file({
      packets: times.length,
      times,
      codec: 'opus',
      outputFrames: times.at(-1)! + PACKET,
    });
    const made = fake();
    await new SoundWindows(opened, 0, made.make).range(0, times.at(-8)!, times.at(-7)!);
    expect(made.fed[0]![0]).toBe(PER_WINDOW - Math.ceil(RATE / PACKET));
  });

  it('fail all the same when the decoder gives less than the packets hold', async () => {
    const times = startsWith(20, { 10: 5000 });
    const opened = await file({ packets: 20, times, outputFrames: times.at(-1)! + PACKET });
    await expect(new SoundWindows(opened, 0, fake({ short: 1 }).make).window(0)).rejects.toThrow(
      /samples where the file says/,
    );
  });
});

describe('sound windows against what the decoder gives', () => {
  it('fail when the decoder gives another rate, another channel count or too few samples', async () => {
    const opened = await file({ packets: 8 });
    await expect(
      new SoundWindows(opened, 0, fake({ rate: 44_100 }).make).window(0),
    ).rejects.toThrow(/44100 Hz/);
    await expect(new SoundWindows(opened, 0, fake({ channels: 2 }).make).window(0)).rejects.toThrow(
      /2 channels/,
    );
    await expect(new SoundWindows(opened, 0, fake({ short: 512 }).make).window(0)).rejects.toThrow(
      /samples where the file says/,
    );
  });
});

describe('PCM samples', () => {
  it('are read in every layout the files have', () => {
    const bytes = Uint8Array.from([0x00, 0x80, 0xff, 0x7f, 0x00, 0x00, 0x01, 0x00]);
    const s16 = pcmSamples(bytes, { format: 's16', bigEndian: false }, 2);
    expect([...s16[0]!]).toEqual([-1, 0]);
    expect(s16[1]![0]).toBeCloseTo(32767 / 32768);
    expect(s16[1]![1]).toBeCloseTo(1 / 32768);
    const big = pcmSamples(
      Uint8Array.from([0x80, 0x00, 0x7f, 0xff]),
      { format: 's16', bigEndian: true },
      1,
    );
    expect(big[0]![0]).toBe(-1);
    const s24 = pcmSamples(
      Uint8Array.from([0x00, 0x00, 0x80, 0xff, 0xff, 0x7f]),
      { format: 's24', bigEndian: false },
      1,
    );
    expect(s24[0]![0]).toBe(-1);
    expect(s24[0]![1]).toBeCloseTo(8388607 / 8388608);
    const u8 = pcmSamples(Uint8Array.from([0, 128, 255]), { format: 'u8', bigEndian: false }, 1);
    expect([...u8[0]!]).toEqual([-1, 0, 127 / 128]);
    const f32 = pcmSamples(
      new Uint8Array(new Float32Array([0.5, -0.25]).buffer),
      { format: 'f32', bigEndian: false },
      1,
    );
    expect([...f32[0]!]).toEqual([0.5, -0.25]);
  });
});

describe('sound windows kept in the media memory', () => {
  /** The windows a track holds are counted once decoded; let the count settle. */
  const settled = nextTurn;

  it('count in the shared cache while the track is open, and are let go of when it closes', async () => {
    const opened = await file({ packets: PER_WINDOW * 3 });
    const before = windowCache.bytes;
    const windows = new SoundWindows(opened, 0, fake().make);
    await windows.window(0);
    await windows.window(1);
    await settled();
    expect(windowCache.bytes).toBe(before + 2 * WINDOW_FRAMES * 4);
    windows.close();
    expect(windowCache.bytes).toBe(before);
  });

  it('decode a window again when the memory limit let go of it, and keep the one read last', async () => {
    const opened = await file({ packets: PER_WINDOW * 4 });
    const made = fake();
    const windows = new SoundWindows(opened, 0, made.make);
    const limit = mediaMemory.limit;
    try {
      for (const w of [0, 1, 2, 3]) await windows.window(w);
      await settled();
      expect(windows.has(0)).toBe(true);
      // A limit whose share for the windows (3/8) holds no more than the one read last.
      mediaMemory.setLimit((WINDOW_FRAMES * 4 * 8) / 3 + 1);
      expect(windows.has(3)).toBe(true);
      expect(windows.has(0)).toBe(false);
      const runs = made.fed.length;
      await windows.window(0);
      expect(made.fed.length).toBeGreaterThan(runs);
      // And the window read last is the one kept now.
      await settled();
      expect(windows.has(0)).toBe(true);
    } finally {
      windows.close();
      mediaMemory.setLimit(limit);
    }
  });

  it('leaves no entry in the shared cache when a closed track is noted or asked again', async () => {
    const opened = await file({ packets: PER_WINDOW * 2 });
    const windows = new SoundWindows(opened, 0, fake().make);
    await windows.window(0);
    windows.close();
    const before = windowCache.bytes;
    windows.note(1);
    expect(windowCache.bytes).toBe(before);
    expect(windowCache.tracks).not.toContain(windows);
  });
});
