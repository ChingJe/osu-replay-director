import { PerPlay } from '../edit/plays.ts';
import type { PlayNumber } from '../edit/plays.ts';
import type { ExportJob, JobPlay } from './job.ts';

const PLAY_NAMES: Readonly<Record<PlayNumber, string>> = { 1: 'First play', 2: 'Second play' };

export function jobPlays(job: Readonly<JobPlay & Pick<ExportJob, 'others'>>): PerPlay<JobPlay> {
  return new PerPlay<JobPlay>(
    job,
    (job.others ?? []).map((other) => [other.play, other]),
  );
}

/**
 * `message` about `play` of `job`, which says whose play it is where the job has more than one.
 * `player`: their name, where the replay was read; else the one the website gave is told.
 */
export function messageOfPlay(
  job: Readonly<JobPlay & Pick<ExportJob, 'others'>>,
  play: PlayNumber,
  message: string,
  player?: string | null,
): string {
  if (job.others === undefined) return message;
  return messageNaming(play, message, player || jobPlays(job).of(play).online.player?.username);
}

/** `message`, which says it is about `play`, played by `player` where that is known. */
export function messageNaming(
  play: PlayNumber,
  message: string,
  player: string | null | undefined,
): string {
  return `${PLAY_NAMES[play]}${player ? ` (${player})` : ''}: ${message}`;
}
