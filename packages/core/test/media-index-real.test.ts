/**
 * The media index of the samples `scripts/make-media-samples.mjs` makes: its video frames and
 * sound packets against the answer of the container reader that has always read them and against
 * what ffprobe counts (another program), and the frame it shows at times against `videoFrameAt`
 * on the whole table.
 */

import { closeSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { buildMediaIndex } from '../src/media/index-file/build.ts';
import {
  frameInPage,
  frameLocation,
  headerLength,
  parseHeader,
} from '../src/media/index-file/file.ts';
import { RECORD_BYTES } from '../src/media/index-file/format.ts';
import type { MediaIndexHeader, PageEntry } from '../src/media/index-file/format.ts';
import { parseRecords, videoPageOf } from '../src/media/index-file/pages.ts';
import { readMatroska } from '../src/media/matroska/read.ts';
import { readMp4 } from '../src/media/mp4/read.ts';
import { readVideo } from '../src/media/probe.ts';
import { VideoReader } from '../src/media/reader.ts';
import { videoFrameAt } from '../src/media/video-info.ts';

interface ProbeStream {
  codec_type: string;
  nb_read_packets?: string;
  sample_rate?: string;
  channels?: number;
}
interface Manifest {
  samples: Record<string, { long: boolean; streams: ProbeStream[] }>;
}

/** The file read a part at a time, as the worker reads it. */
function source(file: string) {
  const handle = openSync(file, 'r');
  const length = statSync(file).size;
  return {
    length,
    read(at: number, count: number): Uint8Array {
      const part = new Uint8Array(count);
      let done = 0;
      while (done < count) done += readSync(handle, part, done, count - done, at + done);
      return part;
    },
    close: () => closeSync(handle),
  };
}

function indexOf(file: string): { header: MediaIndexHeader; bytes: Uint8Array; base: number } {
  const opened = source(file);
  try {
    const parts = buildMediaIndex(opened, 'b'.repeat(64));
    const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let at = 0;
    for (const part of parts) {
      bytes.set(part, at);
      at += part.length;
    }
    const length = headerLength(bytes.subarray(0, 4));
    return { header: parseHeader(bytes.subarray(4, 4 + length)), bytes, base: 4 + length };
  } finally {
    opened.close();
  }
}

function pagesOfTrack(index: ReturnType<typeof indexOf>, pages: PageEntry[]) {
  return pages.map((entry) =>
    parseRecords(
      index.bytes.subarray(
        index.base + entry.at,
        index.base + entry.at + entry.count * RECORD_BYTES,
      ),
      entry,
    ),
  );
}

/** The samples that cannot be read as they are: a picture, the AVI and video in HEVC and ProRes. */
const CONVERTED = ['still.avif', 'mpeg4.avi', 'iphone-hlg.mov', 'hevc-pq.mp4', 'prores-pcm.mov'];

describeWithLocalData(
  'the media index of samples made by ffmpeg',
  [LOCAL_FILES.mediaSampleManifest],
  () => {
    const manifestFile = localPath(LOCAL_FILES.mediaSampleManifest);
    const folder = path.dirname(manifestFile);
    const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as Manifest;
    const indexable = Object.entries(manifest.samples).filter(
      ([name, entry]) =>
        !entry.long && /\.(mp4|mov|mkv|webm|m4a|mka)$/.test(name) && !CONVERTED.includes(name),
    );

    for (const [name, entry] of indexable) {
      it(`lists the frames and packets of ${name} as the reader and ffprobe do`, () => {
        const file = path.join(folder, name);
        const index = indexOf(file);
        const bytes = new Uint8Array(readFileSync(file));
        const probedVideo = entry.streams.find((stream) => stream.codec_type === 'video');
        const { video } = index.header;
        // Video: only the codecs the application decodes are in the index.
        if (video !== null) {
          const extended = /\.(mp4|mov|m4a)$/.test(name)
            ? readMp4(new VideoReader(bytes, undefined, 50_000_000), true)
            : readMatroska(new VideoReader(bytes, undefined, 50_000_000), true);
          expect(video.frames, name).toBe(extended.sizes.length);
          expect(
            Math.abs(video.frames - Number(probedVideo!.nb_read_packets)),
            name,
          ).toBeLessThanOrEqual(name.includes('cut') ? 1 : 0);
          const pages = pagesOfTrack(index, video.pages);
          const offsets = pages.flatMap((page) => [...page.offsets]);
          const sizes = pages.flatMap((page) => [...page.sizes]);
          const times = pages.flatMap((page) => [...page.times]);
          expect(offsets, name).toEqual([...extended.offsets]);
          expect(sizes, name).toEqual([...extended.sizes]);
          expect(times, name).toEqual([...extended.times]);
          // The frame shown at each frame's time and in between is the one of the whole table.
          const presented = Float64Array.from(times).sort();
          const entries = video.pages;
          const videoPages = pages.map(videoPageOf);
          for (const loop of [false, true]) {
            for (const at of [...times, ...times.map((t) => t + 7000)]) {
              const time = at / 1000;
              const { page, atUs } = frameLocation(video, loop, time);
              expect(
                entries[page]!.first + frameInPage(videoPages[page]!, atUs),
                `${name} ${time}`,
              ).toBe(videoFrameAt(presented, video.durationUs, loop, time));
            }
          }
        }
        // Sound: a packet for each ffprobe counts, the packets in order, from the first sample.
        const probedSounds = entry.streams.filter((stream) => stream.codec_type === 'audio');
        expect(index.header.sounds.length).toBeLessThanOrEqual(probedSounds.length);
        for (const sound of index.header.sounds) {
          const probed = probedSounds[sound.index]!;
          if (sound.codec !== 'pcm') {
            expect(sound.packets, `${name} sound ${sound.index}`).toBe(
              Number(probed.nb_read_packets),
            );
          }
          expect(sound.sampleRate).toBe(Number(probed.sample_rate));
          expect(sound.channels).toBe(probed.channels);
          const pages = pagesOfTrack(index, sound.pages);
          const starts = pages.flatMap((page) => [...page.times]);
          expect(starts[0]).toBe(0);
          expect(starts.every((start, i) => i === 0 || start > starts[i - 1]!)).toBe(true);
          expect(sound.outputFrames).toBeGreaterThan(0);
        }
      });
    }

    it('refuses the files that are converted when they are imported', () => {
      for (const name of CONVERTED.filter(
        (entry) => !entry.endsWith('.avif') && !entry.endsWith('.avi'),
      )) {
        expect(() => indexOf(path.join(folder, name)), name).toThrow(/not supported/);
      }
    });

    it('counts the sound of an Opus file to its end, less the padding of its last packet', () => {
      // 2 seconds and 3 seconds of sound at 48 kHz, as ffmpeg encoded them.
      for (const [name, seconds] of [
        ['vp9-opus.webm', 2],
        ['av1-opus.webm', 2],
        ['opus.mka', 3],
      ] as const) {
        const sound = indexOf(path.join(folder, name)).header.sounds[0]!;
        expect(sound.outputFrames - sound.primingFrames, name).toBe(seconds * 48000);
      }
    });

    it('turns a rotated file and reads the codec settings', () => {
      const rotated = indexOf(path.join(folder, 'rotated.mkv')).header.video!;
      expect(rotated.orientation).not.toBe(0);
      expect([rotated.width, rotated.height]).toEqual([rotated.codedHeight, rotated.codedWidth]);
      const h264 = indexOf(path.join(folder, 'aac-48k.mp4')).header.video!;
      expect(h264.codec).toBe('h264');
      expect(h264.description).not.toBeNull();
      expect(h264.codecString).toMatch(/^avc1\./);
    });

    it('indexes the same frames as readVideo for the files it reads', () => {
      for (const name of ['aac-48k.mp4', 'aac-44k.mp4', 'vp9-opus.webm', 'av1-opus.webm']) {
        const file = path.join(folder, name);
        const index = indexOf(file);
        const track = readVideo(new Uint8Array(readFileSync(file)));
        const pages = pagesOfTrack(index, index.header.video!.pages);
        expect(
          pages.flatMap((page) => [...page.offsets]),
          name,
        ).toEqual([...track.offsets]);
        expect(
          pages.flatMap((page) => [...page.sizes]),
          name,
        ).toEqual([...track.sizes]);
        expect(
          pages.flatMap((page) => [...page.times]),
          name,
        ).toEqual([...track.times]);
        expect(index.header.video!.durationUs).toBe(track.durationUs);
      }
    });

    it('indexes a two-hour recording by pages, with every packet of its sound', () => {
      const file = path.join(folder, 'long-2h.mkv');
      const started = Date.now();
      const index = indexOf(file);
      const { video } = index.header;
      expect(video!.frames).toBe(432_000);
      expect(video!.pages.length).toBeGreaterThan(100);
      expect(index.bytes.length).toBeLessThan(20 * 1024 * 1024);
      expect(Date.now() - started).toBeLessThan(60_000);
      // 7,200 seconds of AAC packets of 1,024 samples at 48 kHz.
      expect(Math.abs(index.header.sounds[0]!.packets - (7200.021 * 48000) / 1024)).toBeLessThan(3);
    }, 120_000);
  },
);
