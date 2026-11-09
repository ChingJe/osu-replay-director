/**
 * Finding the user's ffmpeg and what it can do. The application never ships ffmpeg; it runs the
 * one the user installed, as a separate program.
 *
 * Search order: the file the user chose; `ffmpeg` (`ffmpeg.exe`) on PATH; then the usual places
 * of package managers: Windows `%LOCALAPPDATA%\Microsoft\WinGet\Links`, `%USERPROFILE%\scoop\shims`,
 * `C:\ProgramData\chocolatey\bin`, `C:\ffmpeg\bin`; macOS `/opt/homebrew/bin`, `/usr/local/bin`;
 * Linux `/usr/bin`, `/usr/local/bin`, `/snap/bin`. The first that answers `-version` within
 * 5 seconds wins.
 *
 * Encoders: `ffmpeg -hide_banner -encoders` lists what the build has (`missing` otherwise);
 * `testEncoders` encodes one black 256x256 frame with each listed hardware encoder
 * (`-f lavfi -i color=black:s=256x256:r=1 -frames:v 1 -c:v <encoder> -f null -`, 10 s at most
 * each) to tell `available` from `failed`; libx264 needs no test.
 */

import { execFile } from 'node:child_process';
import { mkdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { FfmpegEncoderSupport, FfmpegInfo, FfmpegVideoEncoder } from '@ord/core';
import { FFMPEG_VIDEO_ENCODERS } from '@ord/core';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { OrdError } from '../errors.ts';
import { isRecord } from '../fs/json-guards.ts';
import { killProcessTree } from './kill.ts';

/** Runs a program and collects its output (a fake in tests). */
export type RunProgram = (
  file: string,
  args: readonly string[],
  options: { timeoutMs: number },
) => Promise<{ code: number | null; stdout: string; stderr: string }>;

/**
 * Runs a program without a shell and collects its output. A non-zero exit code is an answer
 * (`code`); a run past `timeoutMs` is killed (with its child processes on Windows, see
 * `killProcessTree`) and answers `code: null` at once, without its output; a program that cannot
 * be started rejects.
 */
export const runProgram: RunProgram = (file, args, { timeoutMs }) =>
  new Promise((resolve, reject) => {
    let timedOut = false;
    const child = execFile(
      file,
      [...args],
      { windowsHide: true, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8', killSignal: 'SIGKILL' },
      (error, stdout, stderr) => {
        clearTimeout(timer);
        if (timedOut) return;
        if (!error) resolve({ code: 0, stdout, stderr });
        else if (typeof error.code === 'number') resolve({ code: error.code, stdout, stderr });
        else if (error.killed) resolve({ code: null, stdout, stderr });
        else reject(error);
      },
    );
    // Not execFile's own timeout: it kills the process only, and then waits for the output to
    // close, which a child process left running (a shim's ffmpeg) can hold open.
    const timer = setTimeout(() => {
      timedOut = true;
      killProcessTree(child);
      child.stdout?.destroy();
      child.stderr?.destroy();
      resolve({ code: null, stdout: '', stderr: '' });
    }, timeoutMs);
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
const ENCODERS_TIMEOUT_MS = 5_000;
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
  } else if (platform === 'darwin') {
    folders.push('/opt/homebrew/bin', '/usr/local/bin');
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

function notFound(userChosen: boolean): FfmpegInfo {
  return {
    found: false,
    path: null,
    userChosen,
    version: null,
    encoders: FFMPEG_VIDEO_ENCODERS.map((encoder) => ({ encoder, state: 'missing' })),
    aac: false,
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

async function readEncoders(
  file: string,
  run: RunProgram,
): Promise<Pick<FfmpegInfo, 'encoders' | 'aac'>> {
  let listed = new Set<string>();
  try {
    const result = await run(file, ['-hide_banner', '-encoders'], {
      timeoutMs: ENCODERS_TIMEOUT_MS,
    });
    if (result.code === 0) listed = listedEncoders(result.stdout);
  } catch {
    // Treated as a build without any of the encoders.
  }
  const encoders = FFMPEG_VIDEO_ENCODERS.map((encoder): FfmpegEncoderSupport => ({
    encoder,
    state: !listed.has(encoder) ? 'missing' : encoder === 'libx264' ? 'available' : 'untested',
  }));
  return { encoders, aac: listed.has('aac') };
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
      ...(await readEncoders(file, options.run)),
    };
  }
  return notFound(options.chosen !== null);
}

/** Whether `encoder` can encode one frame on this computer. */
async function tryEncoder(
  file: string,
  encoder: FfmpegVideoEncoder,
  run: RunProgram,
): Promise<boolean> {
  const args = [
    ...['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=black:s=256x256:r=1'],
    ...['-frames:v', '1', '-c:v', encoder, '-f', 'null', '-'],
  ];
  try {
    return (await run(file, args, { timeoutMs: TEST_TIMEOUT_MS })).code === 0;
  } catch {
    return false;
  }
}

/** `info` with every listed encoder tried (`available` or `failed`). */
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
    const works = await tryEncoder(file, support.encoder, run);
    encoders.push({ encoder: support.encoder, state: works ? 'available' : 'failed' });
  }
  return { ...info, encoders };
}

/**
 * The ffmpeg the application uses: the user's choice is kept in `settingsFile` (JSON, the path
 * only) and the last `FfmpegInfo` in memory until `configure` or `testEncoders`.
 */
export interface FfmpegService {
  status(): Promise<FfmpegInfo>;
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

export function createFfmpegService(options: {
  settingsFile: string;
  /** How programs are run (default `runProgram`; a fake in tests). */
  run?: RunProgram;
}): FfmpegService {
  const { settingsFile, run = runProgram } = options;
  // The latest lookup; replaced by `configure` and `testEncoders`, so that a slow lookup
  // started before them never overwrites their result.
  let current: Promise<FfmpegInfo> | null = null;

  function lookUp(): Promise<FfmpegInfo> {
    const lookup = readChosen(settingsFile).then((chosen) => locateFfmpeg({ chosen, run }));
    current = lookup;
    // A failed lookup is not kept: the next call tries again.
    lookup.catch(() => {
      if (current === lookup) current = null;
    });
    return lookup;
  }

  const service: FfmpegService = {
    status: () => current ?? lookUp(),
    async configure(chosen) {
      current = null;
      await mkdir(path.dirname(settingsFile), { recursive: true });
      await writeFileAtomic(settingsFile, `${JSON.stringify({ path: chosen }, null, 2)}\n`);
      return lookUp();
    },
    testEncoders() {
      const tested = service.status().then((info) => testEncoders(info, run));
      current = tested;
      tested.catch(() => {
        if (current === tested) current = null;
      });
      return tested;
    },
    async executable() {
      const info = await service.status();
      if (!info.found || info.path === null) {
        throw new OrdError(
          'FFMPEG_UNAVAILABLE',
          'ffmpeg was not found. Install it or choose its program in the settings.',
        );
      }
      return info.path;
    },
  };
  return service;
}
