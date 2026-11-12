// Helpers of the end-to-end tests that depend on what the ffmpeg of the computer can do. The
// capability is read the way the app reads it (`ffmpeg.status`), never re-detected by the test.
import { chmod, mkdir, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { FfmpegInfo } from '@ord/core';
import type { Page } from 'playwright';
import { FFMPEG, FFPROBE } from '../test-support/ffmpeg.ts';
import { answerImportDialog, invoke } from './launch.ts';
import type { LaunchedApp } from './launch.ts';

/** What the app's detection says about the ffmpeg it uses now. */
export async function ffmpegInfo(page: Page): Promise<FfmpegInfo> {
  return invoke(page, 'ffmpeg.status', {});
}

/** Whether the ffmpeg the app uses can tone map HDR (`zscale` and `tonemap`). */
export async function canToneMap(page: Page): Promise<boolean> {
  const { found, media } = await ffmpegInfo(page);
  return found && media.filters.zscale && media.filters.tonemap;
}

/**
 * Points the app at a copy of the test ffmpeg that does not list `zscale` in `-filters`, as a
 * build without the library does. POSIX only (the wrapper is a shell script); returns false
 * where it cannot be made. `withFfmpegFound` undoes it.
 */
export async function withoutZscale(launched: LaunchedApp, folder: string): Promise<boolean> {
  if (process.platform === 'win32') return false;
  await mkdir(folder, { recursive: true });
  const wrapper = path.join(folder, 'ffmpeg');
  const script = [
    '#!/bin/sh',
    'case "$*" in',
    `  *-filters*) "${FFMPEG}" "$@" | grep -v -w -e zscale ;;`,
    `  *) exec "${FFMPEG}" "$@" ;;`,
    'esac',
    '',
  ].join('\n');
  await writeFile(wrapper, script);
  await chmod(wrapper, 0o755);
  await symlink(FFPROBE, path.join(folder, 'ffprobe')).catch(() => undefined);
  await answerImportDialog(launched.app, [wrapper]);
  const token = await invoke(launched.page, 'dialog.pickExecutable', { title: 'ffmpeg' });
  const info = await invoke(launched.page, 'ffmpeg.configure', { token });
  return info.found && !info.media.filters.zscale;
}

/** Lets the app search for ffmpeg itself again. */
export async function withFfmpegFound(page: Page): Promise<void> {
  const info = await invoke(page, 'ffmpeg.configure', { token: null });
  if (!info.found) throw new Error('The app did not find ffmpeg again');
}
