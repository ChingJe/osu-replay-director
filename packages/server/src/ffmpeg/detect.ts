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

import type { FfmpegInfo } from '@ord/core';

/** Runs a program and collects its output (a fake in tests). */
export type RunProgram = (
  file: string,
  args: readonly string[],
  options: { timeoutMs: number },
) => Promise<{ code: number | null; stdout: string; stderr: string }>;

export interface FfmpegLocatorOptions {
  /** The file the user chose (absolute), or null to search. */
  chosen: string | null;
  run: RunProgram;
  platform?: NodeJS.Platform;
  env?: Readonly<Record<string, string | undefined>>;
  /** Whether a file exists and is a file (a fake in tests). */
  isFile?: (file: string) => Promise<boolean>;
}

/**
 * Finds ffmpeg and reads its version and encoders (hardware encoders `untested`). A chosen file
 * that is not a working ffmpeg gives `found: false` (the search does not fall back to others,
 * so that the user sees their choice failed).
 */
export function locateFfmpeg(options: FfmpegLocatorOptions): Promise<FfmpegInfo> {
  void options;
  return Promise.reject(new Error('not implemented'));
}

/** `info` with every listed encoder tried (`available` or `failed`). */
export function testEncoders(info: FfmpegInfo, run: RunProgram): Promise<FfmpegInfo> {
  void info;
  void run;
  return Promise.reject(new Error('not implemented'));
}

/** The version in the first line of `ffmpeg -version` (`ffmpeg version 7.1 …` → `7.1`; `n7.1-…` → `7.1`); null when none. */
export function parseFfmpegVersion(output: string): string | null {
  void output;
  throw new Error('not implemented');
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

export function createFfmpegService(options: {
  settingsFile: string;
  run: RunProgram;
}): FfmpegService {
  void options;
  throw new Error('not implemented');
}
