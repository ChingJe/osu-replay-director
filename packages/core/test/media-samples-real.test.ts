/**
 * The readers of media files against files a real encoder writes. `scripts/make-media-samples.mjs`
 * makes small synthetic files with ffmpeg (OBS-like recordings, a phone-like HDR movie, ProRes,
 * fragmented MP4, WebM, sound files) and keeps ffprobe's answer for each in a manifest; this
 * reads every sample the way the application does and compares what it finds with ffprobe's
 * answer, which comes from another program. The user's own recordings in `test-videos` are
 * compared with ffprobe's answer asked for the moment.
 */

import { spawnSync } from 'node:child_process';
import {
  closeSync,
  existsSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  statSync,
} from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FFPROBE, describeWithFfmpeg } from '../../../test-support/ffmpeg.ts';
import {
  LOCAL_DIR,
  LOCAL_FILES,
  describeWithLocalData,
  localPath,
} from '../../../test-support/local-data.ts';
import type { MediaFacts } from '../src/media/facts.ts';
import { inspectMedia } from '../src/media/inspect.ts';
import { judgeMedia } from '../src/media/judge.ts';
import type { JudgeEnv } from '../src/media/judge.ts';
import { readMatroska } from '../src/media/matroska/read.ts';
import { readMp4 } from '../src/media/mp4/read.ts';
import { VideoReader } from '../src/media/reader.ts';

interface ProbeStream {
  index: number;
  codec_type: string;
  codec_name?: string;
  profile?: string;
  width?: number;
  height?: number;
  pix_fmt?: string;
  field_order?: string;
  color_space?: string;
  color_transfer?: string;
  color_primaries?: string;
  r_frame_rate?: string;
  avg_frame_rate?: string;
  nb_read_packets?: string;
  channels?: number;
  sample_rate?: string;
  bits_per_sample?: number;
  tags?: Record<string, string>;
  side_data_list?: { rotation?: number }[];
}

interface Probe {
  format: { duration?: string };
  streams: ProbeStream[];
  lastEnd: number | null;
}

interface Manifest {
  samples: Record<string, Probe & { long: boolean }>;
  failed: string[];
}

/** The file read a part at a time, as the application reads it. */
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

/** Inspects `file` the way the worker does. */
function inspect(file: string): MediaFacts {
  const opened = source(file);
  try {
    return inspectMedia(opened);
  } finally {
    opened.close();
  }
}

const fraction = (text: string | undefined): number | null => {
  const [top, bottom] = (text ?? '').split('/').map(Number);
  return top !== undefined && bottom !== undefined && bottom > 0 ? top / bottom : null;
};

/** How our orientation numbers a turn of `rotation` degrees counter-clockwise (ffprobe's way). */
const ORIENTATION_OF_ROTATION: Readonly<Record<number, number>> = {
  0: 0,
  90: 7,
  180: 2,
  270: 5,
  [-90]: 5,
  [-180]: 2,
  [-270]: 7,
};

const CONTAINER_OF_EXTENSION: Readonly<Record<string, string>> = {
  '.mkv': 'matroska',
  '.webm': 'webm',
  '.mp4': 'mp4',
  '.mov': 'mov',
  '.m4a': 'm4a',
  '.mka': 'mka',
  '.avi': 'avi',
  '.avif': 'avif',
  '.wav': 'wav',
};

const SOUND_CODECS: Readonly<Record<string, string>> = {
  aac: 'aac',
  opus: 'opus',
  vorbis: 'vorbis',
  flac: 'flac',
  mp3: 'mp3',
  ac3: 'ac3',
  eac3: 'eac3',
  alac: 'alac',
  pcm_s16le: 'pcm',
  pcm_s24le: 'pcm',
  pcm_s32le: 'pcm',
  pcm_f32le: 'pcm',
};

const PIXEL_FORMATS: Readonly<Record<string, [number, string]>> = {
  yuv420p: [8, '4:2:0'],
  yuv420p10le: [10, '4:2:0'],
  yuv422p10le: [10, '4:2:2'],
  yuv444p: [8, '4:4:4'],
  yuvj420p: [8, '4:2:0'],
};

const TRANSFERS: Readonly<Record<string, number>> = { 'arib-std-b67': 18, smpte2084: 16, bt709: 1 };
const PRIMARIES: Readonly<Record<string, number>> = { bt2020: 9, bt709: 1 };
const MATRICES: Readonly<Record<string, number>> = { bt2020nc: 9, bt709: 1 };

/** Checks what `found` says against ffprobe's answer `probe` for the file named `name`. */
function expectLikeProbe(name: string, found: MediaFacts, probe: Probe): void {
  const where = `${name}`;
  const extension = path.extname(name).toLowerCase();
  expect(found.problem, where).toBeNull();
  expect(found.container, where).toBe(CONTAINER_OF_EXTENSION[extension]);
  const videoStream = probe.streams.find((stream) => stream.codec_type === 'video');
  const soundStreams = probe.streams.filter((stream) => stream.codec_type === 'audio');
  // The length: ffprobe's, else where its last packet ends.
  const seconds =
    probe.format.duration === undefined ? probe.lastEnd : Number(probe.format.duration);
  if (seconds !== null && found.kind !== 'image' && extension !== '.avi') {
    expect(found.durationMs! / 1000, `${where} length`).toBeCloseTo(seconds, 1);
  }
  if (extension === '.avif') {
    expect(found.kind, where).toBe('image');
    expect(found.image).toMatchObject({ width: videoStream?.width, height: videoStream?.height });
    return;
  }
  if (extension === '.avi') {
    expect(found.kind, where).toBe('other');
    return;
  }
  expect(found.kind, where).toBe(videoStream === undefined ? 'audio' : 'video');
  if (videoStream !== undefined) {
    const video = found.video!;
    const turn =
      videoStream.side_data_list?.find((data) => data.rotation !== undefined)?.rotation ?? 0;
    expect(video.codec, `${where} codec`).toBe(videoStream.codec_name);
    expect(video.orientation, `${where} turn`).toBe(ORIENTATION_OF_ROTATION[turn]);
    const swapped = video.orientation >= 4;
    expect([video.storedWidth, video.storedHeight], where).toEqual([
      videoStream.width,
      videoStream.height,
    ]);
    expect([video.width, video.height], where).toEqual(
      swapped ? [videoStream.height, videoStream.width] : [videoStream.width, videoStream.height],
    );
    if (video.codec === 'h264' || video.codec === 'hevc') {
      const profile =
        videoStream.profile === 'Constrained Baseline' ? 'Baseline' : videoStream.profile;
      expect(video.profileName, `${where} profile`).toBe(profile);
    }
    const pixels = PIXEL_FORMATS[videoStream.pix_fmt ?? ''];
    if (pixels !== undefined && ['h264', 'hevc', 'vp9', 'av1'].includes(video.codec)) {
      expect([video.bitDepth, video.chroma], `${where} pixels`).toEqual(pixels);
    }
    const transfer = TRANSFERS[videoStream.color_transfer ?? ''];
    if (transfer !== undefined && transfer !== 1)
      expect(video.colour?.transfer, `${where} transfer`).toBe(transfer);
    const primaries = PRIMARIES[videoStream.color_primaries ?? ''];
    if (primaries !== undefined && primaries !== 1)
      expect(video.colour?.primaries, `${where} primaries`).toBe(primaries);
    const matrix = MATRICES[videoStream.color_space ?? ''];
    if (matrix !== undefined && matrix !== 1)
      expect(video.colour?.matrix, `${where} matrix`).toBe(matrix);
    if (videoStream.field_order !== undefined && video.codec === 'h264') {
      expect(video.progressive, `${where} scan`).toBe(videoStream.field_order === 'progressive');
    }
    const average = fraction(videoStream.avg_frame_rate);
    const nominal = fraction(videoStream.r_frame_rate);
    if (average !== null && average > 0 && found.video!.frameRate !== null) {
      expect(video.frameRate!.average / average, `${where} frame rate`).toBeCloseTo(1, 1);
      if (nominal !== null) {
        expect(video.frameRate!.variable, `${where} variable`).toBe(
          Math.abs(nominal - average) / average > 0.02,
        );
      }
    }
    if (videoStream.nb_read_packets !== undefined && video.frames !== null) {
      // A recording cut short ends in a block that ffprobe may count; a long Matroska file is
      // sampled for its frame rate and its frames are worked out from its length.
      const probed = Number(videoStream.nb_read_packets);
      const allowed = probed < 1000 ? (name.includes('-cut') ? 1 : 0) : probed * 0.01;
      expect(Math.abs(video.frames - probed), `${where} frames`).toBeLessThanOrEqual(allowed);
    }
  }
  expect(found.sounds.length, `${where} sound tracks`).toBe(soundStreams.length);
  for (const [index, stream] of soundStreams.entries()) {
    const sound = found.sounds[index]!;
    expect(sound.codec, `${where} sound ${index}`).toBe(
      SOUND_CODECS[stream.codec_name ?? ''] ?? 'other',
    );
    expect(sound.channels, `${where} channels ${index}`).toBe(stream.channels);
    expect(sound.sampleRate, `${where} rate ${index}`).toBe(Number(stream.sample_rate));
    const named = stream.tags?.title ?? stream.tags?.handler_name;
    expect(sound.name, `${where} name ${index}`).toBe(
      named === undefined || /handler$/i.test(named) ? null : named,
    );
    if (sound.codec === 'pcm') expect(sound.bitDepth).toBe(stream.bits_per_sample);
  }
}

const FFMPEG: JudgeEnv['ffmpeg'] = {
  media: {
    filters: { zscale: true, tonemap: true, bwdif: true, amix: true },
    encoders: { libx264: true, libopenh264: false, aac: true },
    heic: true,
    ffprobe: null,
  },
  hardwareH264: false,
};

function judged(facts: MediaFacts, bytes: number) {
  return judgeMedia(facts, {
    ffmpeg: FFMPEG,
    bytes,
    local: true,
    prefs: { linkAboveBytes: 1024 ** 3, sounds: 'each', quality: 'balanced' },
    pageUnsupported: { video: false, sounds: [] },
    convertPixelsPerSecond: null,
  });
}

describeWithLocalData('media samples made by ffmpeg', [LOCAL_FILES.mediaSampleManifest], () => {
  const manifestFile = localPath(LOCAL_FILES.mediaSampleManifest);
  const folder = path.dirname(manifestFile);
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as Manifest;
  const names = Object.keys(manifest.samples);

  it('has every sample the script makes', () => {
    expect(manifest.failed).toEqual([]);
    expect(names).toEqual(
      expect.arrayContaining([
        'obs-mkv.mkv',
        'obs-mkv-live.mkv',
        'obs-mkv-cut.mkv',
        'obs-fragmented.mp4',
        'iphone-hlg.mov',
        'rotated.mkv',
        'prores-pcm.mov',
        'h264-high10.mp4',
        'hevc-pq.mp4',
        'h264-interlaced.mp4',
        'aac-51.mp4',
        'aac-44k.mp4',
        'aac-48k.mp4',
        'vp9-opus.webm',
        'av1-opus.webm',
        'mono.m4a',
        'opus.mka',
        'mpeg4.avi',
      ]),
    );
  });

  for (const name of names) {
    const entry = manifest.samples[name]!;
    if (entry.long) continue;
    it(`finds in ${name} what ffprobe finds`, () => {
      expectLikeProbe(name, inspect(path.join(folder, name)), entry);
    });
  }

  it('reads Matroska without cues or duration, and a recording cut short, from the clusters', () => {
    for (const name of ['obs-mkv-live.mkv', 'obs-mkv-cut.mkv']) {
      const found = inspect(path.join(folder, name));
      expect(found.problem, name).toBeNull();
      expect(found.sounds.map((sound) => sound.name)).toEqual(['Desktop Audio']);
    }
    // The video elements read it once the extended reader is asked for, with the frames before the cut.
    for (const name of ['obs-mkv.mkv', 'obs-mkv-live.mkv', 'obs-mkv-cut.mkv']) {
      const bytes = new Uint8Array(readFileSync(path.join(folder, name)));
      const track = readMatroska(new VideoReader(bytes), true);
      const probed = Number(
        manifest.samples[name]!.streams.find((stream) => stream.codec_type === 'video')!
          .nb_read_packets,
      );
      expect(Math.abs(track.sizes.length - probed), name).toBeLessThanOrEqual(
        name.includes('cut') ? 1 : 0,
      );
      expect(track.codec).toBe('h264');
    }
  });

  it('reads the samples of a fragmented MP4 as ffprobe counts its packets', () => {
    const bytes = new Uint8Array(readFileSync(path.join(folder, 'obs-fragmented.mp4')));
    const track = readMp4(new VideoReader(bytes), true);
    const video = manifest.samples['obs-fragmented.mp4']!.streams.find(
      (stream) => stream.codec_type === 'video',
    )!;
    expect(track.sizes.length).toBe(Number(video.nb_read_packets));
    expect(track.codec).toBe('h264');
    expect(track.keys[0]).toBe(1);
  });

  it('reads the same facts a part at a time as it does from memory', () => {
    for (const name of names.filter((n) => !manifest.samples[n]!.long)) {
      const bytes = new Uint8Array(readFileSync(path.join(folder, name)));
      expect(inspect(path.join(folder, name)), name).toEqual(inspectMedia(bytes));
    }
  });

  // The long samples are made with `--long`; they are checked when they are there.
  it.skipIf(manifest.samples['long-2h.mkv'] === undefined)(
    'inspects a two-hour recording in a few reads, without holding it',
    () => {
      const file = path.join(folder, 'long-2h.mkv');
      let read = 0;
      const opened = source(file);
      const started = performance.now();
      const found = inspectMedia({
        length: opened.length,
        read: (at, count) => {
          read += count;
          return opened.read(at, count);
        },
      });
      opened.close();
      expect(performance.now() - started).toBeLessThan(3000);
      expect(read).toBeLessThan(opened.length / 4);
      expect(found.durationMs! / 1000).toBeCloseTo(7200, 0);
      expect(found.video).toMatchObject({ codec: 'h264', width: 64, height: 36 });
      expect(found.video!.frameRate!.average).toBeCloseTo(60, 0);
      expect(Math.abs(found.video!.frames! - 432_000)).toBeLessThan(4320);
      expect(found.sounds).toMatchObject([{ codec: 'aac', channels: 1 }]);
    },
  );

  it.skipIf(manifest.samples['long-12h.mkv'] === undefined)(
    'refuses a video of twelve hours and a minute, and converts a sound file of 90 minutes',
    () => {
      const twelve = inspect(path.join(folder, 'long-12h.mkv'));
      expect(twelve.durationMs! / 3_600_000).toBeCloseTo(12.0167, 2);
      expect(judged(twelve, 1).outcome).toBe('refused');
      const wav = judged(inspect(path.join(folder, 'long-90min.wav')), 1);
      expect(wav).toMatchObject({ outcome: 'convert', kind: 'audio' });
      expect(wav.conversion?.label).toBe('WAV → M4A (AAC)');
    },
  );

  it('judges the samples: what is read as it is, and what is converted and why', () => {
    const outcome = (name: string) =>
      judged(inspect(path.join(folder, name)), statSync(path.join(folder, name)).size);
    for (const name of [
      'obs-mkv.mkv',
      'obs-mkv-live.mkv',
      'obs-mkv-cut.mkv',
      'obs-fragmented.mp4',
      'rotated.mkv',
      'aac-51.mp4',
      'aac-44k.mp4',
      'aac-48k.mp4',
      'vp9-opus.webm',
      'av1-opus.webm',
      'mono.m4a',
      'opus.mka',
    ]) {
      expect(outcome(name).outcome, name).toBe('ready');
    }
    const why = (name: string, property: string) =>
      outcome(name).facts.find((fact) => fact.property === property && fact.verdict !== 'direct');
    expect(why('iphone-hlg.mov', 'video')?.reason?.title).toBe('HEVC');
    expect(why('iphone-hlg.mov', 'color')?.reason?.title).toBe('HDR');
    expect(outcome('iphone-hlg.mov').conversion?.label).toBe(
      'HEVC HDR QuickTime MOV → H.264 SDR MP4',
    );
    expect(outcome('iphone-hlg.mov').conversion?.also).toEqual([
      'Rotation applied',
      expect.stringMatching(/^Frame rate made constant/),
    ]);
    expect(outcome('prores-pcm.mov')).toMatchObject({ outcome: 'convert' });
    expect(why('prores-pcm.mov', 'video')).toBeDefined();
    expect(why('h264-high10.mp4', 'color')?.reason?.title).toBe('Color depth');
    expect(why('hevc-pq.mp4', 'color')?.value).toContain('HDR (PQ)');
    expect(why('h264-interlaced.mp4', 'picture')?.reason?.title).toBe('Interlaced video');
    expect(why('mpeg4.avi', 'container')).toBeDefined();
    expect(outcome('still.avif')).toMatchObject({ kind: 'image', outcome: 'convert' });
  });
});

describeWithFfmpeg('the recordings the user made', () => {
  // OBS's own files: ffprobe is asked at the moment.
  for (const [label, file] of [
    ['an OBS recording in MP4', LOCAL_FILES.recordedVideo],
    ['an OBS recording in Matroska', LOCAL_FILES.recordedMatroska],
  ] as const) {
    describeWithLocalData(label, [file], () => {
      it('is found as ffprobe finds it', () => {
        const recording = localPath(file);
        const answered = spawnSync(
          FFPROBE,
          [
            '-v',
            'error',
            '-count_packets',
            '-show_format',
            '-show_streams',
            '-of',
            'json',
            recording,
          ],
          { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
        );
        const probe = { ...(JSON.parse(answered.stdout) as Omit<Probe, 'lastEnd'>), lastEnd: null };
        // The MP4 of a screen recorder has a timecode track besides: it is passed over.
        probe.streams = probe.streams.filter((stream) => stream.codec_type !== 'data');
        const found = inspect(recording);
        expectLikeProbe(path.basename(recording), found, probe);
        expect(path.relative(LOCAL_DIR, recording)).not.toMatch(/^\.\./);
      });
    });
  }
});

// Files the user put in `media-samples/user`: a phone's video with Dolby Vision, a HEIC photo. They
// are optional, and only must be read without a problem.
const userFolder = path.join(LOCAL_DIR, 'media-samples', 'user');
const userFiles = existsSync(userFolder)
  ? readdirSync(userFolder).filter((name) => !name.startsWith('.'))
  : [];
describe('files the user put in media-samples/user', () => {
  if (userFiles.length === 0) {
    it.skip('has files (optional)', () => {});
    return;
  }
  for (const name of userFiles) {
    it(`reads ${name}`, () => {
      const found = inspect(path.join(userFolder, name));
      expect(found.problem, name).toBeNull();
      expect(found.kind === 'unknown', name).toBe(false);
      if (found.kind === 'video') expect(found.video?.width).toBeGreaterThan(0);
    });
  }
});
