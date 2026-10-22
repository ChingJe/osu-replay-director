/**
 * What the export queue shows of a job and the values of its file name tokens, read from the
 * library: the beatmap's metadata, and for a replay its header (player, mods, accuracy, pp,
 * date). Shared by the desktop application and the command line.
 */

import { accuracy } from '@ord/core';
import type { AppliedMod, ExportJob, FileNameValues, ReplayInfo } from '@ord/core';
import { OrdError } from '../errors.ts';
import type { LibraryService } from '../library.ts';

/** The mods as file names show them: acronyms run together, Classic left out, `NM` for none. */
function modsToken(mods: readonly AppliedMod[]): string {
  const acronyms = mods.map((mod) => mod.acronym).filter((acronym) => acronym !== 'CL');
  return acronyms.length > 0 ? acronyms.join('') : 'NM';
}

/** Accuracy (0–1) as two decimals rounded down, as the game shows it: `98.76`. */
function accuracyToken(value: number): string {
  return (Math.floor(value * 10_000 + 1e-9) / 100).toFixed(2);
}

/** `YYYY-MM-DD` in local time. */
function dateToken(timestamp: number): string {
  const date = new Date(timestamp);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** NOT_FOUND for a job whose beatmap, replay or skin is not in the library, naming which. */
export class NotInLibraryError extends OrdError {
  readonly missing: 'beatmap' | 'replay' | 'skin';

  constructor(missing: 'beatmap' | 'replay' | 'skin') {
    super('NOT_FOUND', `The ${missing} is not in the library.`);
    this.missing = missing;
  }
}

function replayAccuracy(replay: ReplayInfo): number {
  if (replay.accuracy !== undefined) return replay.accuracy;
  const { n300, n100, n50, miss } = replay.counts;
  return accuracy({ count300: n300, count100: n100, count50: n50, countMiss: miss });
}

/**
 * The title and file name values of `job`. Rejects with a {@link NotInLibraryError} when its
 * beatmap, replay or skin is not in the library. `now` dates Auto's videos.
 */
export async function describeExportJob(
  library: LibraryService,
  job: ExportJob,
  now: number,
): Promise<{ title: string; fileNameValues: FileNameValues }> {
  const { source } = job;
  const sets = await library.listBeatmapSets();
  const set = sets.find(
    (candidate) =>
      candidate.id === source.beatmap.setId || candidate.alsoIn?.includes(source.beatmap.setId),
  );
  const difficulty = set?.difficulties.find((candidate) => candidate.md5 === source.beatmap.md5);
  if (!difficulty) throw new NotInLibraryError('beatmap');
  const skins = await library.listSkins();
  if (!skins.some((skin) => skin.id === job.look.skinId)) {
    throw new NotInLibraryError('skin');
  }

  let player = 'Auto';
  let values: Pick<FileNameValues, 'mods' | 'acc' | 'pp' | 'date'>;
  if (source.kind === 'replay') {
    const replays = await library.listReplays(source.beatmap.md5);
    const replay = replays.find(
      (candidate) =>
        candidate.id === source.replayId || candidate.alsoIn?.includes(source.replayId),
    );
    if (!replay) throw new NotInLibraryError('replay');
    player = replay.playerName ?? 'Unknown player';
    values = {
      mods: modsToken(replay.mods),
      acc: accuracyToken(replayAccuracy(replay)),
      pp: typeof replay.pp === 'number' ? String(Math.round(replay.pp)) : '',
      date: dateToken(replay.timestamp),
    };
  } else {
    values = { mods: modsToken(source.mods), acc: '100.00', pp: '', date: dateToken(now) };
  }
  return {
    title: `${player} – ${difficulty.title} [${difficulty.version}]`,
    fileNameValues: {
      player,
      artist: difficulty.artist,
      title: difficulty.title,
      diff: difficulty.version,
      ...values,
    },
  };
}
