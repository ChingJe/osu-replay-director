/**
 * Finding the user's ffmpeg and what it can do. The application never ships ffmpeg; it runs the
 * one the user installed, as a separate program.
 *
 * Search order: the file the user chose; `ffmpeg` (`ffmpeg.exe`) on PATH; then the usual places
 * of package managers: Windows `%LOCALAPPDATA%\Microsoft\WinGet\Links`, `%USERPROFILE%\scoop\shims`,
 * `C:\ProgramData\chocolatey\bin`, `C:\ffmpeg\bin`;
 * Linux `/usr/bin`, `/usr/local/bin`, `/snap/bin`. The first that answers `-version` within
 * 5 seconds wins.
 *
 * Media support (`FfmpegInfo.media`, what converting imported files needs): `-filters` lists
 * `zscale`, `tonemap`, `bwdif` and `amix`; `-encoders` `libx264`, `libopenh264` and `aac`; HEIC pictures
 * made of tiles open from ffmpeg 7.1 (a build from git, whose version is a date or a commit
 * count, is taken as new enough); `ffprobe` is the program of that name in the same folder.
 *
 * Encoders: `ffmpeg -hide_banner -encoders` lists what the build has (`missing` otherwise);
 * `testEncoders` encodes one black 256x256 frame with each listed hardware encoder
 * (`-f lavfi -i color=black:s=256x256:r=1 -frames:v 1 -c:v <encoder> -f null -`, 10 s at most
 * each) to tell `available` from `failed`; libx264 needs no test.
 */

import { execFile } from 'node:child_process';
import { mkdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type {
  FfmpegEncoderSupport,
  FfmpegInfo,
  FfmpegMediaSupport,
  FfmpegVideoEncoder,
} from '@ord/core';
import { FFMPEG_VIDEO_ENCODERS, NO_FFMPEG, NO_FFMPEG_MEDIA } from '@ord/core';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { OrdError } from '../errors.ts';
import { isRecord } from '../fs/json-guards.ts';
import { killProcessTree } from './kill.ts';

/** Runs a program and collects its output (a fake in tests). */
export type RunProgram = (
  file: string,
  args: readonly string[],
  options: { timeoutMs: number; signal?: AbortSignal },
) => Promise<{ code: number | null; stdout: string; stderr: string }>;

/**
 * Runs a program without a shell and collects its output. A non-zero exit code is an answer
 * (`code`); a run past `timeoutMs`, or still running when `signal` is aborted, is killed (with its
 * child processes on Windows, see `killProcessTree`) and answers `code: null` at once, without its
 * output; a program that cannot be started rejects.
 */
export const runProgram: RunProgram = (file, args, { timeoutMs, signal }) =>
  new Promise((resolve, reject) => {
    let stopped = false;
    const child = execFile(
      file,
      [...args],
      { windowsHide: true, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8', killSignal: 'SIGKILL' },
      (error, stdout, stderr) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', stop);
        if (stopped) return;
        if (!error) resolve({ code: 0, stdout, stderr });
        else if (typeof error.code === 'number') resolve({ code: error.code, stdout, stderr });
        else if (error.killed) resolve({ code: null, stdout, stderr });
        else reject(error);
      },
    );
    // Not execFile's own timeout: it kills the process only, and then waits for the output to
    // close, which a child process left running (a shim's ffmpeg) can hold open.
    function stop(): void {
      if (stopped) return;
      stopped = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      killProcessTree(child);
      child.stdout?.destroy();
      child.stderr?.destroy();
      resolve({ code: null, stdout: '', stderr: '' });
    }
    const timer = setTimeout(stop, timeoutMs);
    if (signal?.aborted) stop();
    else signal?.addEventListener('abort', stop, { once: true });
  });

export interface FfmpegLocatorOptions {
  /** The file the user chose (absolute), or null to search. */
  chosen: string | null;
  run: RunProgram;
  platform?: NodeJS.Platform;
  env?: Readonly<Record<string, string | undefined>>;
  /** Whether a file exists and is a file (a fake in tests). */
  isFile?: (file: string) => Promise<boolean>;
}

const VERSION_TIMEOUT_MS = 5_000;
// The first run of ffmpeg on Windows can be held up by a virus scan: the lists get longer.
const LIST_TIMEOUT_MS = 15_000;
const TEST_TIMEOUT_MS = 10_000;

async function isFileOnDisk(file: string): Promise<boolean> {
  try {
    return (await stat(file)).isFile();
  } catch {
    return false;
  }
}

/** Reads an environment variable; Windows' names ignore case (`Path`, `PATH`). */
function envValue(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
  platform: NodeJS.Platform,
): string | undefined {
  if (platform !== 'win32') return env[name];
  const key = Object.keys(env).find((candidate) => candidate.toUpperCase() === name);
  return key === undefined ? undefined : env[key];
}

/** Where to look for ffmpeg, in order, without duplicates: PATH, then the package managers' places. */
function ffmpegCandidates(
  platform: NodeJS.Platform,
  env: Readonly<Record<string, string | undefined>>,
): string[] {
  const windows = platform === 'win32';
  const paths = windows ? path.win32 : path.posix;
  const program = windows ? 'ffmpeg.exe' : 'ffmpeg';
  const folders: string[] = (envValue(env, 'PATH', platform) ?? '')
    .split(paths.delimiter)
    .map((folder) => (windows ? folder.replace(/^"(.*)"$/, '$1') : folder))
    .filter((folder) => folder !== '' && paths.isAbsolute(folder));
  if (windows) {
    const localAppData = envValue(env, 'LOCALAPPDATA', platform);
    const userProfile = envValue(env, 'USERPROFILE', platform);
    if (localAppData) folders.push(paths.join(localAppData, 'Microsoft', 'WinGet', 'Links'));
    if (userProfile) folders.push(paths.join(userProfile, 'scoop', 'shims'));
    folders.push('C:\\ProgramData\\chocolatey\\bin', 'C:\\ffmpeg\\bin');
  } else {
    folders.push('/usr/bin', '/usr/local/bin', '/snap/bin');
  }
  const seen = new Set<string>();
  const files: string[] = [];
  for (const folder of folders) {
    const file = paths.join(folder, program);
    const key = windows ? file.toLowerCase() : file;
    if (seen.has(key)) continue;
    seen.add(key);
    files.push(file);
  }
  return files;
}

/** The version in the first line of `ffmpeg -version` (`ffmpeg version 7.1 …` → `7.1`; `n7.1-…` → `7.1`); null when none. */
export function parseFfmpegVersion(output: string): string | null {
  const firstLine = output.trimStart().split(/\r?\n/, 1)[0] ?? '';
  const match = /^ffmpeg version\s+(\S+)/.exec(firstLine);
  if (!match?.[1]) return null;
  const token = match[1];
  const release = /^n?(\d+(?:\.\d+)+)/.exec(token) ?? /^n?(\d+)$/.exec(token);
  // Builds from git have no release number (`N-118000-g1234567`); their name is the version.
  return release?.[1] ?? token;
}

/** The encoder names listed by `ffmpeg -encoders` (`V....D libx264 …` lines). */
function listedEncoders(output: string): Set<string> {
  const names = new Set<string>();
  for (const line of output.split(/\r?\n/)) {
    const match = /^\s*[VAS][A-Z.]{5}\s+(\S+)/.exec(line);
    if (match?.[1] && match[1] !== '=') names.add(match[1]);
  }
  return names;
}

/**
 * The filter names listed by `ffmpeg -filters` (` T.. zscale  V->V …` lines). Builds before 8.0
 * print three flag columns, later ones two (` TS bwdif  V->V …`).
 */
function listedFilters(output: string): Set<string> {
  const names = new Set<string>();
  for (const line of output.split(/\r?\n/)) {
    const match = /^\s*[A-Z.]{2,3}\s+(\S+)\s/.exec(line);
    if (match?.[1]) names.add(match[1]);
  }
  return names;
}

/** Whether HEIC pictures made of tiles open with the ffmpeg of `version` (7.1 and later; a git build is taken as new). */
export function supportsHeic(version: string | null): boolean {
  const release = /^(\d+)\.(\d+)/.exec(version ?? '');
  if (release !== null) {
    const [major, minor] = [Number(release[1]), Number(release[2])];
    return major > 7 || (major === 7 && minor >= 1);
  }
  // A build named by its date (`2024-10-21-git-…`) opens them from the end of September 2024.
  const built = /^(\d{4})-(\d{2})-(\d{2})/.exec(version ?? '');
  if (built !== null) return `${built[1]}-${built[2]}-${built[3]}` >= '2024-09-30';
  // A build named by its commit count (`N-118000-g…`) is taken as new.
  return version !== null;
}

function notFound(userChosen: boolean): FfmpegInfo {
  return {
    found: false,
    path: null,
    userChosen,
    version: null,
    encoders: FFMPEG_VIDEO_ENCODERS.map((encoder) => ({ encoder, state: 'missing' })),
    aac: false,
    media: NO_FFMPEG_MEDIA,
  };
}

/** The version of the ffmpeg at `file`, or null when it is not a working ffmpeg. */
async function probeVersion(
  file: string,
  run: RunProgram,
  isFile: (file: string) => Promise<boolean>,
): Promise<string | null> {
  if (!(await isFile(file))) return null;
  try {
    const result = await run(file, ['-version'], { timeoutMs: VERSION_TIMEOUT_MS });
    return result.code === 0 ? parseFfmpegVersion(result.stdout) : null;
  } catch {
    return null;
  }
}

/** The names a program lists when asked `args` (empty when it fails). */
async function listed(
  file: string,
  run: RunProgram,
  args: readonly string[],
  timeoutMs: number,
  parse: (output: string) => Set<string>,
): Promise<Set<string>> {
  try {
    const result = await run(file, args, { timeoutMs });
    if (result.code === 0) return parse(result.stdout);
  } catch {
    // Treated as a build without any of them.
  }
  return new Set();
}

/** The ffprobe program beside `file` (the ffmpeg program), or null when there is none. */
async function siblingProbe(
  file: string,
  platform: NodeJS.Platform,
  isFile: (file: string) => Promise<boolean>,
): Promise<string | null> {
  const paths = platform === 'win32' ? path.win32 : path.posix;
  const base = paths.basename(file);
  const name = /^ffmpeg/i.test(base)
    ? base.replace(/^ffmpeg/i, 'ffprobe')
    : platform === 'win32'
      ? 'ffprobe.exe'
      : 'ffprobe';
  const probe = paths.join(paths.dirname(file), name);
  return (await isFile(probe)) ? probe : null;
}

async function readCapabilities(
  file: string,
  run: RunProgram,
  version: string,
  platform: NodeJS.Platform,
  isFile: (file: string) => Promise<boolean>,
): Promise<Pick<FfmpegInfo, 'encoders' | 'aac' | 'media'>> {
  const [encodersListed, filtersListed] = await Promise.all([
    listed(file, run, ['-hide_banner', '-encoders'], LIST_TIMEOUT_MS, listedEncoders),
    listed(file, run, ['-hide_banner', '-filters'], LIST_TIMEOUT_MS, listedFilters),
  ]);
  const encoders = FFMPEG_VIDEO_ENCODERS.map((encoder): FfmpegEncoderSupport => ({
    encoder,
    state: !encodersListed.has(encoder)
      ? 'missing'
      : encoder === 'libx264'
        ? 'available'
        : 'untested',
  }));
  const media: FfmpegMediaSupport = {
    filters: {
      zscale: filtersListed.has('zscale'),
      tonemap: filtersListed.has('tonemap'),
      bwdif: filtersListed.has('bwdif'),
      amix: filtersListed.has('amix'),
    },
    encoders: {
      libx264: encodersListed.has('libx264'),
      libopenh264: encodersListed.has('libopenh264'),
      aac: encodersListed.has('aac'),
    },
    heic: supportsHeic(version),
    ffprobe: await siblingProbe(file, platform, isFile),
  };
  return { encoders, aac: encodersListed.has('aac'), media };
}

/**
 * Finds ffmpeg and reads its version and encoders (hardware encoders `untested`). A chosen file
 * that is not a working ffmpeg gives `found: false` (the search does not fall back to others,
 * so that the user sees their choice failed).
 */
export async function locateFfmpeg(options: FfmpegLocatorOptions): Promise<FfmpegInfo> {
  const platform = options.platform ?? process.platform;
  const isFile = options.isFile ?? isFileOnDisk;
  const candidates =
    options.chosen !== null
      ? [options.chosen]
      : ffmpegCandidates(platform, options.env ?? process.env);
  for (const file of candidates) {
    const version = await probeVersion(file, options.run, isFile);
    if (version === null) continue;
    return {
      found: true,
      path: file,
      userChosen: options.chosen !== null,
      version,
      ...(await readCapabilities(file, options.run, version, platform, isFile)),
    };
  }
  return notFound(options.chosen !== null);
}

/** Whether `encoder` can encode one frame on this computer; `untested` when the test took too long to tell. */
async function tryEncoder(
  file: string,
  encoder: FfmpegVideoEncoder,
  run: RunProgram,
): Promise<'available' | 'failed' | 'untested'> {
  const args = [
    ...['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=black:s=256x256:r=1'],
    ...['-frames:v', '1', '-c:v', encoder, '-f', 'null', '-'],
  ];
  try {
    const { code } = await run(file, args, { timeoutMs: TEST_TIMEOUT_MS });
    if (code === null) return 'untested';
    return code === 0 ? 'available' : 'failed';
  } catch {
    return 'failed';
  }
}

/** `info` with every listed encoder tried (`available`, `failed`, or `untested` when its test took too long). */
export async function testEncoders(info: FfmpegInfo, run: RunProgram): Promise<FfmpegInfo> {
  const file = info.path;
  if (!info.found || file === null) return info;
  const encoders: FfmpegEncoderSupport[] = [];
  // One at a time: hardware encoders share the GPU's few encoding sessions.
  for (const support of info.encoders) {
    if (support.state === 'missing' || support.encoder === 'libx264') {
      encoders.push(support);
      continue;
    }
    encoders.push({
      encoder: support.encoder,
      state: await tryEncoder(file, support.encoder, run),
    });
  }
  return { ...info, encoders };
}

/**
 * The ffmpeg the application uses: the user's choice is kept in `settingsFile` (JSON, the path
 * only) and the last `FfmpegInfo` in memory until `configure` or `testEncoders`. An answer for
 * which a program took too long is not kept: the next call asks again.
 */
export interface FfmpegService {
  status(): Promise<FfmpegInfo>;
  /**
   * Looks for ffmpeg again (the chosen file, else PATH and the usual places), whatever `status`
   * kept: the answer lasts for the whole run, a "not found" included, so this is how a program
   * installed meanwhile is found without restarting.
   */
  refresh(): Promise<FfmpegInfo>;
  configure(path: string | null): Promise<FfmpegInfo>;
  testEncoders(): Promise<FfmpegInfo>;
  /** The executable of a working ffmpeg; rejects with FFMPEG_UNAVAILABLE when there is none. */
  executable(): Promise<string>;
}

/** The chosen path in the settings file; null when there is none or the file is unreadable. */
async function readChosen(settingsFile: string): Promise<string | null> {
  try {
    const parsed: unknown = JSON.parse(await readFile(settingsFile, 'utf8'));
    if (!isRecord(parsed)) return null;
    const chosen = parsed.path;
    return typeof chosen === 'string' && path.isAbsolute(chosen) ? chosen : null;
  } catch {
    return null;
  }
}

/** What a lookup found, and whether the programs it rests on answered in time. */
interface Answer {
  info: FfmpegInfo;
  inTime: boolean;
}

export function createFfmpegService(options: {
  settingsFile: string;
  /** How programs are run (default `runProgram`; a fake in tests). */
  run?: RunProgram;
}): FfmpegService {
  const { settingsFile, run = runProgram } = options;
  // The latest lookup; replaced by `configure` and `testEncoders`, so that a slow lookup
  // started before them never overwrites their result.
  let current: Promise<Answer> | null = null;

  /** Makes `answer` the latest; the next call looks again when it fails or was not in time. */
  function keep(answer: Promise<Answer>): Promise<FfmpegInfo> {
    current = answer;
    const forget = (): void => {
      if (current === answer) current = null;
    };
    answer.then(({ inTime }) => {
      if (!inTime) forget();
    }, forget);
    return answer.then(({ info }) => info);
  }

  async function find(): Promise<Answer> {
    const late = new Set<string>();
    const watched: RunProgram = async (file, ...rest) => {
      const result = await run(file, ...rest);
      if (result.code === null) late.add(file);
      return result;
    };
    const info = await locateFfmpeg({ chosen: await readChosen(settingsFile), run: watched });
    // A program passed over for the one found does not matter, however slow it is.
    const inTime = info.found && info.path !== null ? !late.has(info.path) : late.size === 0;
    return { info, inTime };
  }

  const service: FfmpegService = {
    status: () => (current === null ? keep(find()) : current.then(({ info }) => info)),
    refresh: () => keep(find()),
    async configure(chosen) {
      current = null;
      await mkdir(path.dirname(settingsFile), { recursive: true });
      await writeFileAtomic(settingsFile, `${JSON.stringify({ path: chosen }, null, 2)}\n`);
      return keep(find());
    },
    testEncoders: () =>
      keep(
        (current ?? find()).then(async ({ info, inTime }) => ({
          info: await testEncoders(info, run),
          inTime,
        })),
      ),
    async executable() {
      const info = await service.status();
      if (!info.found || info.path === null) {
        throw new OrdError('FFMPEG_UNAVAILABLE', NO_FFMPEG);
      }
      return info.path;
    },
  };
  return service;
}
