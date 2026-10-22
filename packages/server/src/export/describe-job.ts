/**
 * What the export queue shows of a job and the values of its file name tokens, read from the
 * library: the beatmap's metadata, and for a replay its header (player, mods, accuracy, pp,
 * date). Shared by the desktop application and the command line.
 */

import { playFileNameValues } from '@ord/core';
import type { ExportJob, FileNameValues } from '@ord/core';
import { OrdError } from '../errors.ts';
import type { LibraryService } from '../library.ts';

/** NOT_FOUND for a job whose beatmap, replay or skin is not in the library, naming which. */
export class NotInLibraryError extends OrdError {
  readonly missing: 'beatmap' | 'replay' | 'skin';

  constructor(missing: 'beatmap' | 'replay' | 'skin') {
    super('NOT_FOUND', `The ${missing} is not in the library.`);
    this.missing = missing;
  }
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

  let fileNameValues: FileNameValues;
  if (source.kind === 'replay') {
    const replays = await library.listReplays(source.beatmap.md5);
    const replay = replays.find(
      (candidate) =>
        candidate.id === source.replayId || candidate.alsoIn?.includes(source.replayId),
    );
    if (!replay) throw new NotInLibraryError('replay');
    fileNameValues = playFileNameValues(difficulty, { replay });
  } else {
    fileNameValues = playFileNameValues(difficulty, { autoMods: source.mods, now });
  }
  return {
    title: `${fileNameValues.player} – ${difficulty.title} [${difficulty.version}]`,
    fileNameValues,
  };
}
