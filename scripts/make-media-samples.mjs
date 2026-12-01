// Makes small synthetic media files with ffmpeg, to test the readers of media files against files
// a real encoder writes. Nothing here is anyone else's media: the pictures and sounds come from
// ffmpeg's own test sources. The files and a manifest.json (ffprobe's answer for each file, the
// independent source of what the readers must find) go to <local data>/media-samples/, which is
// never committed.
//
//   node scripts/make-media-samples.mjs [--out <folder>] [--only <name>[,<name>…]] [--long] [--force]
//
// <local data> is ORD_LOCAL_DATA, else the `local` folder next to the repository. `--long` also
// makes the files that take minutes and hundreds of megabytes: a two-hour recording, a video of
// twelve hours and one minute, a sound file of 90 minutes. `--force` makes the files again.
// ORD_FFMPEG_PATH and ORD_FFPROBE_PATH name the programs (else those on PATH).
import { spawnSync } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const option = (name) => {
  const at = argv.indexOf(name);
  return at < 0 ? null : (argv[at + 1] ?? null);
};
const localData = process.env.ORD_LOCAL_DATA
  ? path.resolve(process.env.ORD_LOCAL_DATA)
  : path.resolve(repository, '..', 'local');
const out = path.resolve(option('--out') ?? path.join(localData, 'media-samples'));
const only = option('--only')?.split(',') ?? null;
const withLong = argv.includes('--long');
const force = argv.includes('--force');
const FFMPEG = process.env.ORD_FFMPEG_PATH ?? 'ffmpeg';
const FFPROBE = process.env.ORD_FFPROBE_PATH ?? 'ffprobe';

/** Runs a program to the end; returns its output, or throws with what it said. */
function run(program, args, input) {
  const result = spawnSync(program, args, {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    input,
    windowsHide: true,
  });
  if (result.error) throw new Error(`${program} could not run: ${result.error.message}`);
  if (result.status !== 0) {
    throw new Error(
      `${program} ${args.join(' ')} failed:\n${result.stderr.split('\n').slice(-12).join('\n')}`,
    );
  }
  return result.stdout;
}

const ffmpeg = (args) => run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...args]);

/** A video test source of `width`×`height` at `rate` frames a second for `seconds`. */
const video = (width, height, rate, seconds) => [
  '-f',
  'lavfi',
  '-i',
  `testsrc2=size=${width}x${height}:rate=${rate}:duration=${seconds}`,
];

/** A sound test source: a sine of `frequency` for `seconds`, `rate` samples a second. */
const sound = (frequency, seconds, rate = 48000) => [
  '-f',
  'lavfi',
  '-i',
  `sine=frequency=${frequency}:sample_rate=${rate}:duration=${seconds}`,
];

const H264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p'];
const AAC = ['-c:a', 'aac', '-b:a', '128k'];
const HEVC10 = (colour) => [
  '-c:v',
  'libx265',
  '-preset',
  'ultrafast',
  '-pix_fmt',
  'yuv420p10le',
  '-x265-params',
  `${colour}:log-level=error`,
  '-tag:v',
  'hvc1',
];

/** Copies the first `bytes` of `from` to `to` (a recording that was cut short). */
function copyPrefix(from, to, bytes) {
  const input = openSync(from, 'r');
  const output = openSync(to, 'w');
  const buffer = Buffer.alloc(1024 * 1024);
  let left = bytes;
  while (left > 0) {
    const read = readSync(input, buffer, 0, Math.min(buffer.length, left), null);
    if (read === 0) break;
    writeSync(output, buffer, 0, read);
    left -= read;
  }
  closeSync(input);
  closeSync(output);
}

/**
 * The samples: `name` is the file's name; `make(file, dir)` writes it. `optional` samples may
 * fail (the ffmpeg lacks an encoder) without the run failing; `long` ones are made with `--long`.
 */
const SAMPLES = [
  {
    name: 'obs-mkv.mkv',
    make: (file) =>
      ffmpeg([
        ...video(1280, 720, 60, 3),
        ...sound(440, 3),
        ...sound(880, 3),
        '-map',
        '0:v',
        '-map',
        '1:a',
        '-map',
        '2:a',
        ...H264,
        ...AAC,
        '-ac:a:0',
        '2',
        '-ac:a:1',
        '1',
        '-metadata:s:a:0',
        'title=Desktop Audio',
        '-metadata:s:a:1',
        'title=Mic/Aux',
        file,
      ]),
  },
  {
    // A recording written as it goes: no cues, no duration.
    name: 'obs-mkv-live.mkv',
    make: (file) =>
      ffmpeg([
        ...video(1280, 720, 60, 3),
        ...sound(440, 3),
        ...H264,
        ...AAC,
        '-metadata:s:a:0',
        'title=Desktop Audio',
        '-live',
        '1',
        file,
      ]),
  },
  {
    // The same cut short, in the middle of a cluster.
    name: 'obs-mkv-cut.mkv',
    make: (file, dir) => {
      const live = path.join(dir, 'obs-mkv-live.mkv');
      if (!existsSync(live)) throw new Error('needs obs-mkv-live.mkv');
      copyPrefix(live, file, Math.floor(statSync(live).size * 0.7));
    },
  },
  {
    name: 'obs-fragmented.mp4',
    make: (file) =>
      ffmpeg([
        ...video(1280, 720, 60, 3),
        ...sound(440, 3),
        ...H264,
        ...AAC,
        '-movflags',
        '+frag_keyframe+empty_moov+default_base_moof',
        file,
      ]),
  },
  {
    // Like a phone's: HEVC 10-bit HLG in BT.2020, turned by a tag, a variable frame rate, AAC.
    name: 'iphone-hlg.mov',
    make: (file, dir) => {
      const base = path.join(dir, '.iphone-base.mov');
      ffmpeg([
        ...video(640, 360, 60, 3),
        ...sound(440, 3),
        '-vf',
        "select='not(mod(n,2))+not(mod(n,7))'",
        '-fps_mode',
        'vfr',
        ...HEVC10('colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc'),
        ...AAC,
        base,
      ]);
      ffmpeg(['-display_rotation', '90', '-i', base, '-c', 'copy', file]);
      rmSync(base, { force: true });
    },
  },
  {
    // H.264 in Matroska, turned by a tag (the roll of the projection).
    name: 'rotated.mkv',
    make: (file, dir) => {
      const base = path.join(dir, '.rotated-base.mp4');
      ffmpeg([...video(320, 180, 30, 2), ...H264, base]);
      ffmpeg(['-display_rotation', '90', '-i', base, '-c', 'copy', file]);
      rmSync(base, { force: true });
    },
  },
  {
    name: 'prores-pcm.mov',
    make: (file) =>
      ffmpeg([
        ...video(320, 180, 30, 2),
        ...sound(440, 2),
        '-c:v',
        'prores_ks',
        '-profile:v',
        '3',
        '-pix_fmt',
        'yuv422p10le',
        '-c:a',
        'pcm_s24le',
        file,
      ]),
  },
  {
    name: 'h264-high10.mp4',
    make: (file) =>
      ffmpeg([
        ...video(320, 180, 30, 2),
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-pix_fmt',
        'yuv420p10le',
        file,
      ]),
  },
  {
    name: 'hevc-pq.mp4',
    make: (file) =>
      ffmpeg([
        ...video(320, 180, 30, 2),
        ...HEVC10('colorprim=bt2020:transfer=smpte2084:colormatrix=bt2020nc'),
        file,
      ]),
  },
  {
    name: 'h264-interlaced.mp4',
    make: (file) =>
      ffmpeg([
        ...video(320, 240, 30, 2),
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-pix_fmt',
        'yuv420p',
        '-flags',
        '+ilme+ildct',
        '-x264-params',
        'tff=1',
        file,
      ]),
  },
  {
    name: 'aac-51.mp4',
    make: (file) =>
      ffmpeg([
        ...video(320, 180, 30, 2),
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:sample_rate=48000:duration=2,pan=5.1|FL=c0|FR=c0|FC=c0|LFE=c0|BL=c0|BR=c0',
        ...H264,
        ...AAC,
        file,
      ]),
  },
  {
    name: 'aac-44k.mp4',
    make: (file) =>
      ffmpeg([...video(320, 180, 30, 2), ...sound(440, 2, 44100), ...H264, ...AAC, file]),
  },
  {
    name: 'aac-48k.mp4',
    make: (file) =>
      ffmpeg([...video(320, 180, 30, 2), ...sound(440, 2, 48000), ...H264, ...AAC, file]),
  },
  {
    name: 'vp9-opus.webm',
    make: (file) =>
      ffmpeg([
        ...video(320, 180, 30, 2),
        ...sound(440, 2),
        '-c:v',
        'libvpx-vp9',
        '-b:v',
        '300k',
        '-c:a',
        'libopus',
        file,
      ]),
  },
  {
    name: 'av1-opus.webm',
    make: (file) =>
      ffmpeg([
        ...video(320, 180, 30, 2),
        ...sound(440, 2),
        '-c:v',
        'libaom-av1',
        '-cpu-used',
        '8',
        '-b:v',
        '300k',
        '-c:a',
        'libopus',
        file,
      ]),
  },
  {
    name: 'mono.m4a',
    make: (file) => ffmpeg([...sound(440, 3), '-ac', '1', ...AAC, file]),
  },
  {
    name: 'opus.mka',
    make: (file) => ffmpeg([...sound(440, 3), '-c:a', 'libopus', file]),
  },
  {
    name: 'mpeg4.avi',
    make: (file) =>
      ffmpeg([
        ...video(320, 180, 25, 2),
        ...sound(440, 2),
        '-c:v',
        'mpeg4',
        '-c:a',
        'libmp3lame',
        file,
      ]),
  },
  {
    name: 'still.avif',
    optional: true,
    make: (file) =>
      ffmpeg([
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=320x240:rate=1:duration=1',
        '-frames:v',
        '1',
        '-c:v',
        'libaom-av1',
        '-still-picture',
        '1',
        '-cpu-used',
        '8',
        file,
      ]),
  },
  {
    // Two hours of 64×36 at 60 frames a second with mono sound, at a constant 750 kb/s of video
    // (padded with filler data): about 730 MB, as large as a recording of that length can be, so that
    // a reader that holds the file whole cannot hide in the memory of a small file.
    name: 'long-2h.mkv',
    long: true,
    make: (file) =>
      ffmpeg([
        ...video(64, 36, 60, 7200),
        ...sound(440, 7200),
        '-ac',
        '1',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-b:v',
        '750k',
        '-minrate',
        '750k',
        '-maxrate',
        '750k',
        '-bufsize',
        '1500k',
        '-x264-params',
        'nal-hrd=cbr',
        '-pix_fmt',
        'yuv420p',
        ...AAC,
        '-b:a',
        '64k',
        file,
      ]),
  },
  {
    // Twelve hours and a minute at one frame a second: longer than the files taken.
    name: 'long-12h.mkv',
    long: true,
    make: (file) =>
      ffmpeg([
        ...video(32, 18, 1, 43260),
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-crf',
        '35',
        '-pix_fmt',
        'yuv420p',
        '-g',
        '60',
        file,
      ]),
  },
  {
    // Ninety minutes of 8 kHz sound.
    name: 'long-90min.wav',
    long: true,
    make: (file) => ffmpeg([...sound(440, 5400, 8000), '-c:a', 'pcm_s16le', file]),
  },
];

/** ffprobe's answer for `file`: the format, every stream, and where the last packet ends. */
function probe(file, long) {
  const text = run(FFPROBE, [
    '-v',
    'error',
    ...(long ? [] : ['-count_packets']),
    '-show_format',
    '-show_streams',
    '-of',
    'json',
    file,
  ]);
  const answer = JSON.parse(text);
  let lastEnd = null;
  if (!long) {
    const packets = run(FFPROBE, [
      '-v',
      'error',
      '-show_entries',
      'packet=pts_time,duration_time',
      '-of',
      'csv=p=0',
      file,
    ]);
    for (const line of packets.split('\n')) {
      const [pts, duration] = line.split(',').map(Number);
      if (Number.isFinite(pts))
        lastEnd = Math.max(lastEnd ?? 0, pts + (Number.isFinite(duration) ? duration : 0));
    }
  }
  return { ...answer, lastEnd };
}

mkdirSync(out, { recursive: true });
const manifest = {
  made: new Date().toISOString(),
  ffmpeg: run(FFMPEG, ['-version']).split('\n')[0],
  samples: {},
  failed: [],
};
// A run of some samples keeps what the manifest says of the others that are still there.
try {
  const before = JSON.parse(readFileSync(path.join(out, 'manifest.json'), 'utf8'));
  for (const [name, entry] of Object.entries(before.samples ?? {})) {
    if (existsSync(path.join(out, name))) manifest.samples[name] = entry;
  }
} catch {
  // No manifest yet.
}
const wanted = SAMPLES.filter(
  (sample) =>
    (only === null || only.includes(sample.name)) && (withLong || !sample.long || only !== null),
);
for (const sample of wanted) {
  const file = path.join(out, sample.name);
  // Only a file made by this run is removed when something fails: a good one stays.
  let made = false;
  try {
    if (force || !existsSync(file)) {
      made = true;
      process.stdout.write(`making ${sample.name}\n`);
      sample.make(file, out);
    }
    manifest.samples[sample.name] = {
      long: sample.long === true,
      ...probe(file, sample.long === true),
    };
  } catch (error) {
    if (made) rmSync(file, { force: true });
    process.stderr.write(
      `${sample.optional ? 'skipped' : 'FAILED'} ${sample.name}: ${String(error.message).split('\n')[0]}\n`,
    );
    if (!sample.optional) manifest.failed.push(sample.name);
  }
}
writeFileSync(path.join(out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
process.stdout.write(`${Object.keys(manifest.samples).length} samples in ${out}\n`);
if (manifest.failed.length > 0) process.exit(1);
