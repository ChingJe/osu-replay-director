import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { NO_FFMPEG_MEDIA } from '@ord/core';
import type { FfmpegInfo } from '@ord/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RunProgram } from '../src/ffmpeg/detect.ts';
import {
  createFfmpegService,
  locateFfmpeg,
  parseFfmpegVersion,
  supportsHeic,
  runProgram,
  testEncoders,
} from '../src/ffmpeg/detect.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';
import { until } from '../../../test-support/timing.ts';

const VERSION_OUTPUT = [
  'ffmpeg version 7.1 Copyright (c) 2000-2024 the FFmpeg developers',
  'built with gcc 14.2.0',
  'configuration: --enable-gpl --enable-libx264',
].join('\n');

const ENCODERS_OUTPUT = [
  'Encoders:',
  ' V..... = Video',
  ' A..... = Audio',
  ' S..... = Subtitle',
  ' ------',
  ' V....D libx264              libx264 H.264 / AVC / MPEG-4 AVC (codec h264)',
  ' V....D h264_nvenc           NVIDIA NVENC H.264 encoder (codec h264)',
  ' V....D hevc_nvenc           NVIDIA NVENC hevc encoder (codec hevc)',
  ' V..... h264_qsv             H.264 / AVC (Intel Quick Sync Video acceleration) (codec h264)',
  ' A....D aac                  AAC (Advanced Audio Coding)',
  ' A....D libopus              libopus Opus (codec opus)',
].join('\n');

const FILTERS_OUTPUT = [
  'Filters:',
  '  T.. = Timeline support',
  '  .S. = Slice threading',
  '  ..C = Command support',
  '  A = Audio input/output',
  ' ... amix             N->A       Audio mixing.',
  ' TS. bwdif            V->V       Deinterlace the input image.',
  ' ... zscale           V->V       Apply resizing, colorspace and bit depth conversion.',
  ' T.. tonemap          V->V       Conversion to/from different dynamic ranges.',
  ' ... scale            V->V       Scale the input video size.',
].join('\n');

interface FakeProgram {
  version?: string;
  encoders?: string;
  filters?: string;
  /** Exit code of the version query (default 0; null: it took too long). */
  versionCode?: number | null;
  /** Hardware encoders whose one-frame test works. */
  working?: readonly string[];
  /** Throws instead of answering (e.g. the run timed out or the file cannot be executed). */
  throws?: boolean;
}

/** A fake `RunProgram` answering as the programs in `programs` would; records every call. */
function fakeRun(programs: Record<string, FakeProgram>) {
  const calls: { file: string; args: readonly string[]; timeoutMs: number }[] = [];
  const run: RunProgram = async (file, args, { timeoutMs }) => {
    calls.push({ file, args, timeoutMs });
    const program = programs[file];
    if (!program) throw new Error(`spawn ${file} ENOENT`);
    if (program.throws) throw new Error('timed out');
    if (args.includes('-version')) {
      const { versionCode: code = 0, version: stdout = '' } = program;
      return { code, stdout, stderr: '' };
    }
    if (args.includes('-encoders')) return { code: 0, stdout: program.encoders ?? '', stderr: '' };
    if (args.includes('-filters')) return { code: 0, stdout: program.filters ?? '', stderr: '' };
    const encoder = args[args.indexOf('-c:v') + 1] ?? '';
    const works = program.working?.includes(encoder) ?? false;
    return { code: works ? 0 : 1, stdout: '', stderr: works ? '' : 'Cannot load nvcuda.dll' };
  };
  return { run, calls };
}

const FFMPEG: FakeProgram = {
  version: VERSION_OUTPUT,
  encoders: ENCODERS_OUTPUT,
  filters: FILTERS_OUTPUT,
};

function files(...present: string[]) {
  const set = new Set(present);
  return async (file: string) => set.has(file);
}

describe('what ffmpeg can do for media', () => {
  const locate = (program: FakeProgram, present: string[] = ['/usr/bin/ffmpeg']) => {
    const { run } = fakeRun({ '/usr/bin/ffmpeg': program });
    return locateFfmpeg({
      chosen: null,
      run,
      platform: 'linux',
      env: { PATH: '/usr/bin' },
      isFile: files(...present),
    });
  };

  it('tells the filters and encoders of the conversions, and finds ffprobe beside ffmpeg', async () => {
    const full = await locate(FFMPEG, ['/usr/bin/ffmpeg', '/usr/bin/ffprobe']);
    expect(full.media.ffprobe).toBe('/usr/bin/ffprobe');
    expect(full.media.filters).toEqual({ zscale: true, tonemap: true, bwdif: true, amix: true });
    const lean = await locate({
      version: VERSION_OUTPUT,
      encoders: ' V....D libopenh264 OpenH264\n A....D aac AAC',
      filters: ' ... scale V->V Scale\n T.. tonemap V->V Tone',
    });
    expect(lean.media).toEqual({
      filters: { zscale: false, tonemap: true, bwdif: false, amix: false },
      encoders: { libx264: false, libopenh264: true, aac: true },
      heic: true,
      ffprobe: null,
    });
  });

  it('finds ffprobe.exe beside a Windows ffmpeg, and a probe beside a renamed program', async () => {
    const { run } = fakeRun({ 'C:\\Tools\\ffmpeg.exe': FFMPEG, 'C:\\Tools\\encode.exe': FFMPEG });
    const present = files(
      'C:\\Tools\\ffmpeg.exe',
      'C:\\Tools\\ffprobe.exe',
      'C:\\Tools\\encode.exe',
    );
    const named = await locateFfmpeg({
      chosen: 'C:\\Tools\\ffmpeg.exe',
      run,
      platform: 'win32',
      isFile: present,
    });
    expect(named.media.ffprobe).toBe('C:\\Tools\\ffprobe.exe');
    const renamed = await locateFfmpeg({
      chosen: 'C:\\Tools\\encode.exe',
      run,
      platform: 'win32',
      isFile: present,
    });
    expect(renamed.media.ffprobe).toBe('C:\\Tools\\ffprobe.exe');
  });

  it('opens HEIC from ffmpeg 7.1, and takes a build from git as new', () => {
    expect(supportsHeic('7.1')).toBe(true);
    expect(supportsHeic('7.1.2')).toBe(true);
    expect(supportsHeic('8.0')).toBe(true);
    expect(supportsHeic('7.0.2')).toBe(false);
    expect(supportsHeic('6.1.1')).toBe(false);
    expect(supportsHeic('2025-01-10-git-abcdef-full_build')).toBe(true);
    expect(supportsHeic('2024-09-30-git-abcdef-full_build')).toBe(true);
    expect(supportsHeic('2024-08-12-git-abcdef-full_build')).toBe(false);
    expect(supportsHeic('N-118000-g1234567')).toBe(true);
    expect(supportsHeic(null)).toBe(false);
  });

  it('reads the two flag columns that the filter list has from ffmpeg 8.0', async () => {
    const found = await locate({
      version: VERSION_OUTPUT,
      encoders: ENCODERS_OUTPUT,
      filters:
        'Filters:\n .. amix              N->A       Audio mixing.\n TS bwdif             V->V       Deinterlace.\n .S zscale            V->V       Resize.',
    });
    expect(found.media.filters).toEqual({ zscale: true, tonemap: false, bwdif: true, amix: true });
  });

  it('reads a build that answers nothing to -filters as one without the filters', async () => {
    const found = await locate({ version: VERSION_OUTPUT, encoders: ENCODERS_OUTPUT });
    expect(found.found).toBe(true);
    expect(found.media.filters).toEqual({
      zscale: false,
      tonemap: false,
      bwdif: false,
      amix: false,
    });
  });
});

describe('parseFfmpegVersion', () => {
  it('reads release numbers and git builds', () => {
    expect(parseFfmpegVersion(VERSION_OUTPUT)).toBe('7.1');
    expect(parseFfmpegVersion('ffmpeg version n7.1-3-g1234567 Copyright')).toBe('7.1');
    expect(parseFfmpegVersion('ffmpeg version 6.1.1-3ubuntu5 Copyright')).toBe('6.1.1');
    expect(parseFfmpegVersion('ffmpeg version 7.1-essentials_build-www.gyan.dev')).toBe('7.1');
    expect(parseFfmpegVersion('ffmpeg version 2024-10-21-git-baa23e40c1-full_build')).toBe(
      '2024-10-21-git-baa23e40c1-full_build',
    );
    expect(parseFfmpegVersion('ffmpeg version N-117000-gabcdef Copyright')).toBe(
      'N-117000-gabcdef',
    );
  });

  it('is null for other programs', () => {
    expect(parseFfmpegVersion('ffprobe version 7.1')).toBeNull();
    expect(parseFfmpegVersion('Python 3.12.1')).toBeNull();
    expect(parseFfmpegVersion('')).toBeNull();
  });
});

describe('locateFfmpeg', () => {
  it('finds ffmpeg on PATH and reads its encoders', async () => {
    const { run, calls } = fakeRun({ '/opt/bin/ffmpeg': FFMPEG });
    const info = await locateFfmpeg({
      chosen: null,
      run,
      platform: 'linux',
      env: { PATH: '/nothing/here:/opt/bin' },
      isFile: files('/opt/bin/ffmpeg', '/opt/bin/ffprobe'),
    });
    expect(info).toEqual<FfmpegInfo>({
      found: true,
      path: '/opt/bin/ffmpeg',
      userChosen: false,
      version: '7.1',
      encoders: [
        { encoder: 'libx264', state: 'available' },
        { encoder: 'h264_nvenc', state: 'untested' },
        { encoder: 'hevc_nvenc', state: 'untested' },
        { encoder: 'av1_nvenc', state: 'missing' },
        { encoder: 'h264_qsv', state: 'untested' },
        { encoder: 'hevc_qsv', state: 'missing' },
        { encoder: 'av1_qsv', state: 'missing' },
        { encoder: 'h264_amf', state: 'missing' },
        { encoder: 'hevc_amf', state: 'missing' },
        { encoder: 'av1_amf', state: 'missing' },
      ],
      aac: true,
      media: {
        filters: { zscale: true, tonemap: true, bwdif: true, amix: true },
        encoders: { libx264: true, libopenh264: false, aac: true },
        heic: true,
        ffprobe: '/opt/bin/ffprobe',
      },
    });
    expect(calls.map((call) => [call.file, call.args.join(' '), call.timeoutMs])).toEqual([
      ['/opt/bin/ffmpeg', '-version', 5000],
      ['/opt/bin/ffmpeg', '-hide_banner -encoders', 15000],
      ['/opt/bin/ffmpeg', '-hide_banner -filters', 15000],
    ]);
  });

  it('skips files that are not a working ffmpeg', async () => {
    const { run } = fakeRun({
      '/a/ffmpeg': { throws: true },
      '/b/ffmpeg': { version: 'ffmpeg version 7.0', versionCode: 1 },
      '/c/ffmpeg': { version: 'something else' },
      '/d/ffmpeg': FFMPEG,
    });
    const info = await locateFfmpeg({
      chosen: null,
      run,
      platform: 'linux',
      env: { PATH: '/a:/b:/c:/d:relative' },
      isFile: files('/a/ffmpeg', '/b/ffmpeg', '/c/ffmpeg', '/d/ffmpeg', 'relative/ffmpeg'),
    });
    expect(info.path).toBe('/d/ffmpeg');
  });

  it('looks in the package managers’ places on Windows after PATH', async () => {
    const { run, calls } = fakeRun({ 'C:\\ffmpeg\\bin\\ffmpeg.exe': FFMPEG });
    const info = await locateFfmpeg({
      chosen: null,
      run,
      platform: 'win32',
      env: {
        Path: 'C:\\Windows\\system32;"C:\\Tools";C:\\windows\\System32',
        LOCALAPPDATA: 'C:\\Users\\Ann\\AppData\\Local',
        USERPROFILE: 'C:\\Users\\Ann',
      },
      // Every candidate exists, so the order of the runs is the search order.
      isFile: async () => true,
    });
    expect(info.path).toBe('C:\\ffmpeg\\bin\\ffmpeg.exe');
    expect(calls.filter((call) => call.args[0] === '-version').map((call) => call.file)).toEqual([
      'C:\\Windows\\system32\\ffmpeg.exe',
      'C:\\Tools\\ffmpeg.exe',
      'C:\\Users\\Ann\\AppData\\Local\\Microsoft\\WinGet\\Links\\ffmpeg.exe',
      'C:\\Users\\Ann\\scoop\\shims\\ffmpeg.exe',
      'C:\\ProgramData\\chocolatey\\bin\\ffmpeg.exe',
      'C:\\ffmpeg\\bin\\ffmpeg.exe',
    ]);
  });

  it('looks in the system’s places on Linux', async () => {
    const order = async (platform: NodeJS.Platform) => {
      const { run, calls } = fakeRun({});
      const info = await locateFfmpeg({
        chosen: null,
        run,
        platform,
        env: { PATH: '/usr/local/bin' },
        isFile: async () => true,
      });
      expect(info.found).toBe(false);
      return calls.map((call) => call.file);
    };
    expect(await order('linux')).toEqual([
      '/usr/local/bin/ffmpeg',
      '/usr/bin/ffmpeg',
      '/snap/bin/ffmpeg',
    ]);
  });

  it('does not run files that do not exist', async () => {
    const { run, calls } = fakeRun({ '/usr/bin/ffmpeg': FFMPEG });
    const info = await locateFfmpeg({
      chosen: null,
      run,
      platform: 'linux',
      env: {},
      isFile: files('/usr/bin/ffmpeg'),
    });
    expect(info.path).toBe('/usr/bin/ffmpeg');
    expect(calls.every((call) => call.file === '/usr/bin/ffmpeg')).toBe(true);
  });

  it('uses the chosen file', async () => {
    const { run } = fakeRun({ '/home/ann/ffmpeg-7/ffmpeg': FFMPEG, '/usr/bin/ffmpeg': FFMPEG });
    const info = await locateFfmpeg({
      chosen: '/home/ann/ffmpeg-7/ffmpeg',
      run,
      platform: 'linux',
      env: { PATH: '/usr/bin' },
      isFile: async () => true,
    });
    expect(info).toMatchObject({
      found: true,
      path: '/home/ann/ffmpeg-7/ffmpeg',
      userChosen: true,
    });
  });

  it('does not fall back to another ffmpeg when the chosen file fails', async () => {
    const { run, calls } = fakeRun({ '/usr/bin/ffmpeg': FFMPEG, '/home/ann/x': { throws: true } });
    for (const chosen of ['/home/ann/missing', '/home/ann/x']) {
      const info = await locateFfmpeg({
        chosen,
        run,
        platform: 'linux',
        env: { PATH: '/usr/bin' },
        isFile: files('/usr/bin/ffmpeg', '/home/ann/x'),
      });
      expect(info).toEqual({
        found: false,
        path: null,
        userChosen: true,
        version: null,
        encoders: expect.arrayContaining([{ encoder: 'libx264', state: 'missing' }]),
        aac: false,
        media: NO_FFMPEG_MEDIA,
      });
      expect(info.encoders.every((support) => support.state === 'missing')).toBe(true);
    }
    expect(calls.some((call) => call.file === '/usr/bin/ffmpeg')).toBe(false);
  });

  it('reports a build without libx264 or AAC', async () => {
    const { run } = fakeRun({
      '/usr/bin/ffmpeg': { version: VERSION_OUTPUT, encoders: ' V....D h264_amf  AMD AMF' },
    });
    const info = await locateFfmpeg({
      chosen: null,
      run,
      platform: 'linux',
      env: {},
      isFile: files('/usr/bin/ffmpeg'),
    });
    expect(info.aac).toBe(false);
    expect(info.encoders.find((support) => support.encoder === 'libx264')?.state).toBe('missing');
    expect(info.encoders.find((support) => support.encoder === 'h264_amf')?.state).toBe('untested');
  });
});

describe('testEncoders', () => {
  it('tries each listed hardware encoder with one black frame', async () => {
    const { run, calls } = fakeRun({
      '/usr/bin/ffmpeg': { ...FFMPEG, working: ['h264_nvenc'] },
    });
    const located = await locateFfmpeg({
      chosen: null,
      run,
      platform: 'linux',
      env: {},
      isFile: files('/usr/bin/ffmpeg'),
    });
    calls.length = 0;
    const tested = await testEncoders(located, run);
    expect(tested.encoders.slice(0, 5)).toEqual([
      { encoder: 'libx264', state: 'available' },
      { encoder: 'h264_nvenc', state: 'available' },
      { encoder: 'hevc_nvenc', state: 'failed' },
      { encoder: 'av1_nvenc', state: 'missing' },
      { encoder: 'h264_qsv', state: 'failed' },
    ]);
    expect(calls.map((call) => call.timeoutMs)).toEqual([10_000, 10_000, 10_000]);
    expect(calls[0]?.args.join(' ')).toBe(
      '-hide_banner -loglevel error -f lavfi -i color=black:s=256x256:r=1 -frames:v 1 -c:v h264_nvenc -f null -',
    );
  });

  it('leaves an encoder whose test took too long as not tried, and tries it the next time', async () => {
    const { run } = fakeRun({ '/usr/bin/ffmpeg': { ...FFMPEG, working: ['h264_nvenc'] } });
    const located = await locateFfmpeg({
      chosen: null,
      run,
      platform: 'linux',
      env: {},
      isFile: files('/usr/bin/ffmpeg'),
    });
    const late: RunProgram = async () => ({ code: null, stdout: '', stderr: '' });
    const state = (info: FfmpegInfo) =>
      info.encoders.find((support) => support.encoder === 'h264_nvenc')?.state;
    const tested = await testEncoders(located, late);
    expect(state(tested)).toBe('untested');
    expect(state(await testEncoders(tested, run))).toBe('available');
  });

  it('leaves a missing ffmpeg as it is', async () => {
    const { run, calls } = fakeRun({});
    const info = await locateFfmpeg({ chosen: '/x', run, isFile: async () => false });
    expect(await testEncoders(info, run)).toEqual(info);
    expect(calls).toEqual([]);
  });
});

describe('createFfmpegService', () => {
  let root: string;
  beforeEach(async () => {
    root = await makeTempRoot();
  });
  afterEach(async () => {
    await removeTempRoot(root);
  });

  it('keeps the chosen file in the settings and the last result in memory', async () => {
    const settingsFile = path.join(root, 'settings', 'ffmpeg.json');
    const chosen = path.join(root, 'my-ffmpeg');
    await writeFile(chosen, '');
    const { run, calls } = fakeRun({ [chosen]: { ...FFMPEG, working: ['hevc_nvenc'] } });
    const service = createFfmpegService({ settingsFile, run });

    const configured = await service.configure(chosen);
    expect(configured).toMatchObject({ found: true, path: chosen, userChosen: true });
    expect(JSON.parse(await readFile(settingsFile, 'utf8'))).toEqual({ path: chosen });

    const runs = calls.length;
    expect(await service.status()).toEqual(configured);
    expect(calls.length).toBe(runs);
    expect(await service.executable()).toBe(chosen);

    const tested = await service.testEncoders();
    expect(tested.encoders.find((support) => support.encoder === 'hevc_nvenc')?.state).toBe(
      'available',
    );
    expect(await service.status()).toEqual(tested);

    // A new service reads the choice back.
    const again = createFfmpegService({ settingsFile, run });
    expect((await again.status()).path).toBe(chosen);

    expect((await service.configure(null)).userChosen).toBe(false);
    expect(JSON.parse(await readFile(settingsFile, 'utf8'))).toEqual({ path: null });
  });

  it('keeps a "not found" until it is asked to look again, and then finds a program installed meanwhile', async () => {
    const settingsFile = path.join(root, 'ffmpeg.json');
    const chosen = path.join(root, 'later-ffmpeg');
    await writeFile(settingsFile, JSON.stringify({ path: chosen }));
    const { run, calls } = fakeRun({ [chosen]: FFMPEG });
    const service = createFfmpegService({ settingsFile, run });
    // Not there yet: the answer is kept for the whole run.
    expect((await service.status()).found).toBe(false);
    await writeFile(chosen, '');
    expect((await service.status()).found).toBe(false);
    expect(calls).toEqual([]);

    // Search again finds it, and what `status` says from then on is that.
    const found = await service.refresh();
    expect(found).toMatchObject({ found: true, path: chosen, userChosen: true });
    const runs = calls.length;
    expect(runs).toBeGreaterThan(0);
    expect(await service.status()).toEqual(found);
    expect(await service.executable()).toBe(chosen);
    expect(calls.length).toBe(runs);

    // And it looks again, rather than repeating itself, once the file is gone.
    await rm(chosen);
    expect((await service.refresh()).found).toBe(false);
    expect((await service.status()).found).toBe(false);
    await expect(service.executable()).rejects.toMatchObject({ code: 'FFMPEG_UNAVAILABLE' });
  });

  it('asks again after an answer that came too late, instead of keeping it as a no', async () => {
    const settingsFile = path.join(root, 'ffmpeg.json');
    const chosen = path.join(root, 'slow-ffmpeg');
    await writeFile(chosen, '');
    await writeFile(settingsFile, JSON.stringify({ path: chosen }));
    const { run, calls } = fakeRun({ [chosen]: { ...FFMPEG, working: ['h264_nvenc'] } });
    // Held up by a virus scanner, say: killed after its time, which answers no code.
    let slow = '-version';
    const service = createFfmpegService({
      settingsFile,
      run: async (file, args, options) => {
        const answer = await run(file, args, options);
        return args.includes(slow) ? { code: null, stdout: '', stderr: '' } : answer;
      },
    });
    expect((await service.status()).found).toBe(false);
    slow = '-encoders';
    expect(await service.status()).toMatchObject({ found: true, aac: false });
    // Nor does a test of the encoders keep the list that did not come.
    expect(await service.testEncoders()).toMatchObject({ aac: false });
    slow = '-none';
    const info = await service.status();
    expect(info.aac).toBe(true);
    expect(info.encoders.find((support) => support.encoder === 'libx264')?.state).toBe('available');
    const runs = calls.length;
    expect(await service.status()).toEqual(info);
    expect(calls.length).toBe(runs);
    // The lists have the same time to come in: a first run is slow for either.
    const limit = (list: string) => calls.find((call) => call.args.includes(list))!.timeoutMs;
    expect(limit('-encoders')).toBe(limit('-filters'));
  });

  it('keeps the program it found although another one on PATH never answers', async () => {
    const name = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
    const [stuck, works] = [path.join(root, 'a', name), path.join(root, 'b', name)];
    for (const file of [stuck, works]) {
      await mkdir(path.dirname(file));
      await writeFile(file, '', { mode: 0o755 });
    }
    vi.stubEnv('PATH', [stuck, works].map((file) => path.dirname(file)).join(path.delimiter));
    try {
      const { run, calls } = fakeRun({ [stuck]: { versionCode: null }, [works]: FFMPEG });
      const service = createFfmpegService({ settingsFile: path.join(root, 'ffmpeg.json'), run });
      const info = await service.status();
      expect(info).toMatchObject({ found: true, path: works, aac: true });
      expect(calls[0]?.file).toBe(stuck);
      const runs = calls.length;
      expect(await service.status()).toEqual(info);
      expect(calls.length).toBe(runs);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('rejects with FFMPEG_UNAVAILABLE when there is no working ffmpeg', async () => {
    const settingsFile = path.join(root, 'ffmpeg.json');
    await writeFile(settingsFile, JSON.stringify({ path: path.join(root, 'gone') }));
    const service = createFfmpegService({ settingsFile, run: fakeRun({}).run });
    expect((await service.status()).found).toBe(false);
    await expect(service.executable()).rejects.toMatchObject({ code: 'FFMPEG_UNAVAILABLE' });
  });

  it('ignores an unreadable settings file', async () => {
    const settingsFile = path.join(root, 'ffmpeg.json');
    await writeFile(settingsFile, '{ not json');
    const info = await createFfmpegService({ settingsFile, run: fakeRun({}).run }).status();
    expect(info).toMatchObject({ found: false, userChosen: false });
  });
});

describe('runProgram', () => {
  it('collects the output and the exit code', async () => {
    const script = "process.stdout.write('out'); process.stderr.write('err'); process.exit(3)";
    expect(await runProgram(process.execPath, ['-e', script], { timeoutMs: 10_000 })).toEqual({
      code: 3,
      stdout: 'out',
      stderr: 'err',
    });
    expect(
      await runProgram(process.execPath, ['-e', "console.log('ok')"], { timeoutMs: 10_000 }),
    ).toEqual({ code: 0, stdout: 'ok\n', stderr: '' });
  });

  it('answers code null when the program runs too long', async () => {
    const result = await runProgram(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      timeoutMs: 300,
    });
    expect(result.code).toBeNull();
  });

  it('answers code null at once and kills the program when it is stopped', async () => {
    const stop = new AbortController();
    const started = performance.now();
    const running = runProgram(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      timeoutMs: 60_000,
      signal: stop.signal,
    });
    stop.abort();
    expect((await running).code).toBeNull();
    // Loose on purpose: unstopped, it would wait for the minute.
    expect(performance.now() - started).toBeLessThan(30_000);
    const stopped = new AbortController();
    stopped.abort();
    expect(
      await runProgram(process.execPath, ['-e', "console.log('ok')"], {
        timeoutMs: 10_000,
        signal: stopped.signal,
      }),
    ).toEqual({ code: null, stdout: '', stderr: '' });
  });

  it('kills a program that ignores SIGTERM when it runs too long', async () => {
    const root = await makeTempRoot();
    try {
      const pidFile = path.join(root, 'pid');
      const script = [
        "process.on('SIGTERM', () => {});",
        `require('node:fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));`,
        'setInterval(() => {}, 1000);',
      ].join('\n');
      const started = performance.now();
      const result = await runProgram(process.execPath, ['-e', script], { timeoutMs: 1_000 });
      expect(result.code).toBeNull();
      // Loose on purpose (about a second): unkilled, it would never end.
      expect(performance.now() - started).toBeLessThan(30_000);
      const pid = Number(await readFile(pidFile, 'utf8'));
      const alive = () => {
        try {
          process.kill(pid, 0);
          return true;
        } catch {
          return false;
        }
      };
      await until(() => !alive(), {
        timeoutMs: 5_000,
        intervalMs: 50,
        what: 'the program to be killed',
      });
      expect(alive()).toBe(false);
    } finally {
      await removeTempRoot(root);
    }
  });

  it('rejects when the program cannot be started', async () => {
    await expect(runProgram('/no/such/program', [], { timeoutMs: 1000 })).rejects.toThrow();
  });
});
