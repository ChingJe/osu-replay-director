/**
 * The video reader against files a real encoder writes: ffmpeg makes short videos of every codec
 * and container taken (H.264 with B-frames and AAC sound, VP9, AV1 in MP4; VP8, VP9 with Opus,
 * AV1 in WebM) and ffprobe tells their frames, which the reader must find the same.
 */

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { FFMPEG, FFPROBE, describeWithFfmpeg } from '../../../test-support/ffmpeg.ts';
import { readVideo } from '../src/media/probe.ts';

const CASES = [
  {
    file: 'h264.mp4',
    video: ['-c:v', 'libx264', '-bf', '2'],
    audio: ['-c:a', 'aac'],
    codec: 'h264',
    sound: 'mp4a',
  },
  { file: 'vp9.mp4', video: ['-c:v', 'libvpx-vp9'], audio: null, codec: 'vp9', sound: null },
  {
    file: 'av1.mp4',
    video: ['-c:v', 'libaom-av1', '-cpu-used', '8'],
    audio: null,
    codec: 'av1',
    sound: null,
  },
  { file: 'vp8.webm', video: ['-c:v', 'libvpx'], audio: null, codec: 'vp8', sound: null },
  {
    file: 'vp9.webm',
    video: ['-c:v', 'libvpx-vp9'],
    audio: ['-c:a', 'libopus'],
    codec: 'vp9',
    sound: 'A_OPUS',
  },
  {
    file: 'av1.webm',
    video: ['-c:v', 'libaom-av1', '-cpu-used', '8'],
    audio: null,
    codec: 'av1',
    sound: null,
  },
] as const;

function run(program: string, args: readonly string[]): string {
  const result = spawnSync(program, args, {
    encoding: 'utf8',
    timeout: 120_000,
    windowsHide: true,
  });
  if (result.status !== 0) throw new Error(`${program} failed: ${result.stderr}`);
  return result.stdout;
}

/** A file larger than the reader's window, read a part at a time as in memory. */
function sameReadInParts(file: string): number {
  const bytes = new Uint8Array(readFileSync(file));
  let reads = 0;
  const parts = readVideo({
    length: bytes.length,
    read: (at, count) => {
      reads++;
      return bytes.slice(at, at + count);
    },
  });
  expect(parts).toEqual(readVideo(bytes));
  return reads;
}

describeWithFfmpeg('readVideo on files ffmpeg writes', () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'ord-video-'));
  afterAll(() => rmSync(folder, { recursive: true, force: true }));

  it('reads large files a part at a time as it reads them whole', () => {
    // Noise does not compress: a few MB. ffmpeg writes the MP4's moov box after its samples.
    const source = [
      '-f',
      'lavfi',
      '-i',
      'nullsrc=size=320x240:rate=25:duration=4,geq=random(1)*255:128:128',
    ];
    const mp4 = path.join(folder, 'large.mp4');
    run(FFMPEG, [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      ...source,
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      mp4,
    ]);
    const webm = path.join(folder, 'large.webm');
    run(FFMPEG, [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      ...source,
      '-c:v',
      'libvpx-vp9',
      '-deadline',
      'realtime',
      '-b:v',
      '4M',
      '-cluster_size_limit',
      '65536',
      webm,
    ]);
    for (const file of [mp4, webm]) {
      expect(readFileSync(file).length).toBeGreaterThan(400_000);
      const reads = sameReadInParts(file);
      expect(reads).toBeLessThan(200);
    }
    const bytes = readFileSync(mp4);
    // The moov box is after the samples.
    expect(bytes.indexOf('moov')).toBeGreaterThan(bytes.indexOf('mdat'));
    // Making the noise is slow (47 s measured on two busy cores), hence the long limit.
  }, 180_000);

  for (const sample of CASES) {
    it(`reads ${sample.file} as ffprobe does`, () => {
      const file = path.join(folder, sample.file);
      run(FFMPEG, [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-f',
        'lavfi',
        '-i',
        'testsrc=size=96x64:rate=25:duration=1.2',
        ...(sample.audio === null ? [] : ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=1.2']),
        ...sample.video,
        '-g',
        '6',
        '-pix_fmt',
        'yuv420p',
        ...(sample.audio ?? []),
        file,
      ]);
      const packets = JSON.parse(
        run(FFPROBE, [
          '-v',
          'error',
          '-select_streams',
          'v:0',
          '-show_entries',
          'packet=pts_time,flags,size',
          '-of',
          'json',
          file,
        ]),
      ) as { packets: { pts_time: string; flags: string; size: string }[] };
      const bytes = new Uint8Array(readFileSync(file));
      const track = readVideo(bytes);
      // Read a part at a time (as the main process reads it), it is the same.
      expect(
        readVideo({ length: bytes.length, read: (at, count) => bytes.slice(at, at + count) }),
      ).toEqual(track);
      expect(track.info).toMatchObject({
        codec: sample.codec,
        width: 96,
        height: 64,
        audio: sample.sound,
      });
      expect(track.info.frames).toBe(packets.packets.length);
      expect([...track.sizes]).toEqual(packets.packets.map((packet) => Number(packet.size)));
      expect([...track.keys]).toEqual(
        packets.packets.map((packet) => (packet.flags.startsWith('K') ? 1 : 0)),
      );
      const times = packets.packets.map((packet) => Math.round(Number(packet.pts_time) * 1e6));
      for (let i = 0; i < times.length; i++)
        expect(Math.abs(track.times[i]! - times[i]!)).toBeLessThanOrEqual(1000);
      expect(track.info.durationMs).toBeGreaterThanOrEqual(1199);
      expect(track.info.durationMs).toBeLessThanOrEqual(1300);
    });
  }
});
