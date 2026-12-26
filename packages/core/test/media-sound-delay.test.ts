import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { FFMPEG, describeWithFfmpeg } from '../../../test-support/ffmpeg.ts';
import { ffmpegSoundStart } from '../../../test-support/sound-marks.ts';
import { buildMediaIndex } from '../src/media/index-file/build.ts';
import { parseHeader } from '../src/media/index-file/file.ts';
import { soundFirstFrame } from '../src/media/index-file/window-size.ts';

const RATE = 48_000;
/** Where the burst of noise starts in the source, and how long it is, samples. */
const BURST_AT = RATE / 2;
const BURST = 2400;

function ffmpeg(args: readonly string[]): Float32Array {
  const run = spawnSync(FFMPEG, ['-v', 'error', '-y', ...args], {
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
  });
  if (run.status !== 0) throw new Error(`ffmpeg ${args.join(' ')}:\n${run.stderr.toString()}`);
  const out = run.stdout;
  return new Float32Array(out.buffer.slice(out.byteOffset, out.byteOffset + out.length));
}

const RAW = ['-map', '0:a:0', '-ac', '1', '-f', 'f32le', '-'];

/** Where in `sound` the noise `burst` lies: where the two are most alike. */
function placeOf(burst: Float32Array, sound: Float32Array): number {
  let best = { at: NaN, score: 0 };
  for (let at = 0; at + burst.length <= sound.length; at++) {
    let score = 0;
    for (let i = 0; i < burst.length; i++) score += burst[i]! * sound[at + i]!;
    if (score > best.score) best = { at, score };
  }
  return best.at;
}

describeWithFfmpeg('a sound that a codec delays', () => {
  let folder: string;
  let source: string;
  let burst: Float32Array;

  beforeAll(() => {
    folder = mkdtempSync(path.join(os.tmpdir(), 'ord-delay-'));
    source = path.join(folder, 'source.wav');
    const noise = `if(between(n,${BURST_AT},${BURST_AT + BURST - 1}),random(0)-0.5,0)`;
    ffmpeg([
      ...['-f', 'lavfi', '-i', `aevalsrc='${noise}':s=${RATE}:d=1`],
      ...['-c:a', 'pcm_f32le', source],
    ]);
    burst = ffmpeg(['-i', source, ...RAW]).slice(BURST_AT, BURST_AT + BURST);
  });
  afterAll(() => rmSync(folder, { recursive: true, force: true }));

  /** How many samples later than in the source the burst is, counted from the first picture. */
  function late(file: string): number {
    const bytes = new Uint8Array(readFileSync(file));
    const [, header] = buildMediaIndex(
      { length: bytes.length, read: (at, count) => bytes.subarray(at, at + count) },
      'a'.repeat(64),
    );
    const { video, sounds } = parseHeader(header!);
    const track = sounds[0]!;
    // Every sample the decoder gives, those of the codec's delay among them. A browser gives none
    // for the first Vorbis packet, which ffmpeg gives and marks to be dropped.
    const all = track.codec === 'vorbis' ? [] : ['-flags2', '+skip_manual'];
    const decoded = ffmpeg([...all, '-i', file, ...RAW]);
    const picture = (video!.pages[0]!.minUs * RATE) / 1e6;
    return (
      placeOf(burst, decoded) - track.primingFrames + soundFirstFrame(track) - picture - BURST_AT
    );
  }

  it('reads Vorbis in MP4 whose headers take many kilobytes as Vorbis', () => {
    const file = path.join(folder, 'six-channels.mp4');
    ffmpeg([
      ...['-f', 'lavfi', '-i', 'testsrc=size=64x36:rate=50:duration=1', '-i', source],
      ...['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p'],
      ...['-c:a', 'libvorbis', '-q:a', '10', '-ac', '6', file],
    ]);
    const bytes = new Uint8Array(readFileSync(file));
    const [, header] = buildMediaIndex(
      { length: bytes.length, read: (at, count) => bytes.subarray(at, at + count) },
      'a'.repeat(64),
    );
    const [track] = parseHeader(header!).sounds;
    expect([track?.codec, track?.channels, track?.sampleRate]).toEqual(['vorbis', 6, RATE]);
    expect(late(file)).toBe(0);
  });

  for (const [codec, encoder] of [
    ['aac', ['aac', '-b:a', '192k']],
    ['mp3', ['libmp3lame', '-b:a', '192k']],
    ['opus', ['libopus', '-b:a', '192k']],
    ['vorbis', ['libvorbis', '-b:a', '192k']],
    ['flac', ['flac', '-strict', '-2']],
  ] as const) {
    it(`plays at its time in Matroska and in MP4 (${codec})`, () => {
      const make = (name: string): string => {
        const file = path.join(folder, `${codec}-${name}`);
        ffmpeg([
          ...['-f', 'lavfi', '-i', 'testsrc=size=64x36:rate=50:duration=1', '-i', source],
          ...['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p'],
          ...['-c:a', ...encoder, file],
        ]);
        return file;
      };
      const remuxed = (from: string, name: string, options: string[] = []): string => {
        const file = path.join(folder, `${codec}-${name}`);
        ffmpeg(['-i', from, '-c', 'copy', ...options, file]);
        return file;
      };
      const mkv = make('encoded.mkv');
      // A writer of Matroska rounds what it puts off its times by to a millisecond.
      const tick = RATE / 1000;
      if (codec === 'vorbis') expect(Math.abs(late(mkv))).toBeLessThanOrEqual(tick);
      else expect(late(mkv)).toBe(0);
      expect(Math.abs(late(remuxed(mkv, 'again.mkv')))).toBeLessThanOrEqual(tick);
      expect(Math.abs(late(remuxed(mkv, 'from-mkv.mp4')))).toBeLessThanOrEqual(tick);
      const mp4 = make('encoded.mp4');
      expect(late(mp4)).toBe(0);
      expect(Math.abs(late(remuxed(mp4, 'from-mp4.mkv')))).toBeLessThanOrEqual(tick);
      if (codec !== 'opus') return;
      // Without an edit list the pre-skip takes the file's first time, so ffmpeg plays it later.
      const unedited = remuxed(mp4, 'unedited.mp4', ['-use_editlist', '0']);
      expect(late(unedited)).toBe(Math.round(ffmpegSoundStart(unedited) * RATE));
      expect(late(unedited)).toBe(312);
    });
  }
});
