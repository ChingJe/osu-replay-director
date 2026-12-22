/**
 * The sound of files whose packets do not follow one another: clips joined together, a stream
 * saved after it lost packets. ffmpeg makes the files, with the times of the sound's packets
 * moved, and ffprobe says when each packet plays; the decoder is a stand-in that gives every
 * packet its samples, valued by the packet's number, so a sample of a window says which packet
 * is heard there (0: none is).
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { FFMPEG, FFPROBE, describeWithFfmpeg } from '../../../test-support/ffmpeg.ts';
import { SoundWindows } from '../src/render/media/sound-windows.ts';
import type { CodecMaker } from '../src/render/media/sound-windows.ts';
import { openMemoryFile } from './media-memory.ts';

const RATE = 48_000;
const AAC = 1024;

const md5 = (bytes: Uint8Array): string => createHash('md5').update(bytes).digest('hex');

/** What ffprobe says of the packets of a file's sound: when each plays (s), and by the hash of its bytes its number from 1. */
function probed(file: string): { times: number[]; numbers: Map<string, number> } {
  const run = spawnSync(
    FFPROBE,
    [
      ...['-v', 'error', '-select_streams', 'a:0', '-show_data_hash', 'md5'],
      ...['-show_entries', 'packet=pts_time,data_hash', '-of', 'csv=p=0', file],
    ],
    { windowsHide: true },
  );
  if (run.status !== 0) throw new Error(run.stderr.toString());
  const times: number[] = [];
  const numbers = new Map<string, number>();
  for (const line of run.stdout.toString().trim().split(/\r?\n/)) {
    const [time, hash] = line.split(',');
    times.push(Number(time));
    numbers.set(hash!.replace('MD5:', '').toLowerCase(), times.length);
  }
  return { times, numbers };
}

/** The whole sound of the file, window after window: the number of the packet heard at each sample. */
async function heard(file: string, numbers: Map<string, number>): Promise<Float32Array> {
  const codec: CodecMaker = (track, output) => ({
    decode: ({ data }) => {
      const block = new Float32Array(AAC).fill(numbers.get(md5(data))!);
      output(
        Array.from({ length: track.channels }, () => block),
        track.sampleRate,
      );
    },
    flush: async () => {},
    close: () => {},
  });
  const windows = new SoundWindows(
    await openMemoryFile(new Uint8Array(readFileSync(file))),
    0,
    codec,
  );
  const all = new Float32Array(windows.endFrame);
  for (let w = 0; w < windows.windows; w++) {
    const window = (await windows.window(w))!;
    all.set(window.channels[0]!, window.first);
  }
  return all;
}

describeWithFfmpeg('the sound of a file whose packets leave holes', () => {
  let folder: string;
  beforeAll(() => {
    folder = mkdtempSync(path.join(os.tmpdir(), 'ord-holes-'));
  });
  afterAll(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  /** A video of 25 s with noise for its sound, the times of the sound's packets moved by `times` (ffmpeg's `setts`). */
  function make(name: string, times: string, options: string[] = []): string {
    const file = path.join(folder, name);
    const run = spawnSync(
      FFMPEG,
      [
        ...['-v', 'error', '-y'],
        ...['-f', 'lavfi', '-i', 'testsrc=s=64x64:r=30:d=25'],
        ...['-f', 'lavfi', '-i', `anoisesrc=r=${RATE}:d=25:a=0.1:s=5`],
        ...['-ac', '2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '64k'],
        ...['-bsf:a', `setts=ts=${times}`, ...options, file],
      ],
      { windowsHide: true },
    );
    if (run.status !== 0) throw new Error(run.stderr.toString());
    return file;
  }

  /** Two holes, one of 100 ms and one of 30 ms: in the first window and in the second. */
  const HOLES = String.raw`PTS+if(gte(N\,200)\,4800\,0)+if(gte(N\,700)\,1440\,0)`;

  it('plays each packet at its time, with silence in the holes (MP4)', async () => {
    for (const [name, options] of [
      ['holes.mp4', []],
      ['fragments.mp4', ['-movflags', 'frag_keyframe+empty_moov']],
    ] as const) {
      const file = make(name, HOLES, [...options]);
      const { times, numbers } = probed(file);
      const sound = await heard(file, numbers);
      const start = (packet: number): number => Math.round(times[packet - 1]! * RATE);
      expect(start(201) - start(200), name).toBe(AAC + 4800);
      expect(start(701) - start(700), name).toBe(AAC + 1440);
      // The first packet is before the start of the file, and the last one may be cut.
      for (let packet = 2; packet < times.length; packet++) {
        expect(sound[start(packet)], `${name} ${packet}`).toBe(packet);
        expect(sound[start(packet) + AAC - 1], `${name} ${packet}`).toBe(packet);
      }
      for (const packet of [200, 700]) {
        const hole = sound.subarray(start(packet) + AAC, start(packet + 1));
        expect(
          hole.every((sample) => sample === 0),
          name,
        ).toBe(true);
      }
    }
  }, 60_000);

  it('plays each packet at its time, with silence in the holes (Matroska)', async () => {
    const file = path.join(folder, 'holes.mkv');
    const made = make('source.mp4', HOLES);
    expect(
      spawnSync(FFMPEG, ['-v', 'error', '-y', '-i', made, '-c', 'copy', file], {
        windowsHide: true,
      }).status,
    ).toBe(0);
    const { times, numbers } = probed(file);
    const sound = await heard(file, numbers);
    // The times are in milliseconds: a packet is heard over the middle of its span.
    for (let packet = 1; packet < times.length; packet++) {
      const start = Math.round((times[packet - 1]! - times[0]!) * RATE);
      expect(sound[start + AAC / 2], `${packet}`).toBe(packet);
    }
    const middle = (packet: number): number =>
      Math.round(((times[packet - 1]! + times[packet]!) / 2 - times[0]!) * RATE + AAC / 2);
    expect(sound[middle(200)]).toBe(0);
    expect(sound[middle(700)]).toBe(0);
  }, 60_000);

  it('plays the samples of PCM at their time, with silence in the hole (Matroska)', async () => {
    const file = path.join(folder, 'pcm.mkv');
    const raw = path.join(folder, 'pcm.raw');
    const noise = ['-f', 'lavfi', '-i', `anoisesrc=r=${RATE}:d=12:a=0.1:s=7`, '-ac', '1'];
    const pcm = ['-c:a', 'pcm_s16le'];
    // Every packet is 1024 samples; those from 300 on are 150 ms late.
    const late = ['-bsf:a', String.raw`setts=ts=PTS+if(gte(N\,300)\,7200\,0)`];
    for (const output of [
      [...pcm, ...late, file],
      [...pcm, '-f', 's16le', raw],
    ]) {
      const run = spawnSync(FFMPEG, ['-v', 'error', '-y', ...noise, ...output], {
        windowsHide: true,
      });
      expect(run.stderr.toString()).toBe('');
    }
    const bytes = readFileSync(raw);
    const made = Float32Array.from(
      { length: bytes.length / 2 },
      (_, i) => bytes.readInt16LE(i * 2) / 32768,
    );
    const windows = new SoundWindows(
      await openMemoryFile(new Uint8Array(readFileSync(file))),
      0,
      () => {
        throw new Error('PCM needs no decoder.');
      },
    );
    const heardAll = await windows.range(0, 0, windows.endFrame);
    const sound = heardAll.channels[0]!;
    const end = 300 * AAC;
    expect(sound.subarray(0, end)).toEqual(made.subarray(0, end));
    // The hole is as long as the times say, which are in milliseconds.
    const hole = sound.length - made.length;
    expect(Math.abs(hole - 7200)).toBeLessThanOrEqual(RATE / 1000);
    expect(sound.subarray(end, end + hole).every((sample) => sample === 0)).toBe(true);
    expect(sound.subarray(end + hole)).toEqual(made.subarray(end));
  }, 60_000);

  it('lets the later packet be heard where two overlap', async () => {
    // From packet 300 on the sound is 600 samples early: the one before is cut there.
    const file = make('overlap.mp4', String.raw`PTS-if(gte(N\,300)\,600\,0)`);
    const { times, numbers } = probed(file);
    const sound = await heard(file, numbers);
    const start = (packet: number): number => Math.round(times[packet - 1]! * RATE);
    expect(start(301) - start(300)).toBe(AAC - 600);
    expect(sound[start(301) - 1]).toBe(300);
    for (const packet of [301, 302, 700, 1100]) {
      expect(sound[start(packet)], `${packet}`).toBe(packet);
      expect(sound[start(packet) + AAC - 1], `${packet}`).toBe(packet);
    }
  }, 60_000);
});
