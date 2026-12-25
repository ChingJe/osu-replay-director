// The lines the export queue writes to the application's log about a job: one per step, never one
// per frame, and never a player's name, a title, a folder or anything the user typed.

import { OrdError } from '../errors.ts';
import { pathsToFileNames, type ExportJob, type ExportOnline } from '@ord/core';

const SHORT_ID_LENGTH = 8;

/**
 * `Export a1b2c3d4: <message>`. A file path in the message (a loader's error often names one) is
 * cut to its file name: the log says which file, not where it is in the user's folders.
 */
export function jobLine(id: string, message: string): string {
  return `Export ${id.slice(0, SHORT_ID_LENGTH)}: ${pathsToFileNames(message)}`;
}

/** The system's code for what caused `error`, as ` (EACCES)`; its message would name the file. */
export function causeCode(error: unknown): string {
  const cause = error instanceof OrdError ? error.cause : error;
  const code = (cause as NodeJS.ErrnoException | null | undefined)?.code;
  return typeof code === 'string' ? ` (${code})` : '';
}

function encoderSummary(job: ExportJob): string {
  const { encoder } = job.video;
  return encoder.kind === 'webcodecs'
    ? `built-in ${encoder.codec === 'av1' ? 'AV1' : 'H.264'}, hardware ${encoder.hardware ?? 'auto'}`
    : `ffmpeg ${encoder.encoder}`;
}

export function jobSummary(job: ExportJob): string {
  const { video, output } = job;
  const blur = video.motionBlur.enabled
    ? `motion blur ${video.motionBlur.frames} frames`
    : 'no motion blur';
  const range =
    output.range === null
      ? 'whole video'
      : `range ${Math.round(output.range.start)}–${Math.round(output.range.end)} ms`;
  return `${video.width}x${video.height}, ${video.fps} fps, quality ${video.quality}, ${blur}, ${encoderSummary(job)}, ${range}`;
}

export function onlineSummary(online: ExportOnline): string {
  const parts: string[] = [];
  if (online.beatmap !== null) parts.push('beatmap');
  if (online.boards.length > 0) {
    const counts = online.boards.map((board) => board.scores?.length ?? 0).join(', ');
    const incomplete = online.boards.some((board) => board.incomplete);
    const noun = online.boards.length === 1 ? 'leaderboard' : 'leaderboards';
    parts.push(
      `${online.boards.length} ${noun} (${counts} scores)${incomplete ? ' (some requests failed)' : ''}`,
    );
  }
  if (online.player !== null) parts.push('player');
  if (online.topPlays !== null) parts.push(`best scores ${online.topPlays.length}`);
  if (online.avatars.length > 0) parts.push(`${online.avatars.length} avatars`);
  if (online.pictures.length > 0) parts.push(`${online.pictures.length} pictures`);
  return parts.length === 0 ? 'none' : parts.join(', ');
}
