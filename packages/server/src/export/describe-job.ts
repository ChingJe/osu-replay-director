/**
 * What the export queue shows of a job and the values of its file name tokens, read from the
 * library: the beatmap's metadata, and for a replay its header (player, mods, accuracy, pp,
 * date). Shared by the desktop application and the command line.
 */

import { jobDifficulty, jobReplay, jobStyles, playFileNameValues, rangeToken } from '@ord/core';
import type { ExportJob, FileNameValues } from '@ord/core';
import { playfieldClipsOf, skinEnvironmentsOf } from '@ord/core/edit';
import { OrdError } from '../errors.ts';
import type { LibraryService } from '../library/library.ts';

/** NOT_FOUND for a job whose beatmap, replay or skin is not in the library, naming which. */
export class NotInLibraryError extends OrdError {
  readonly missing: 'beatmap' | 'replay' | 'skin';

  constructor(missing: 'beatmap' | 'replay' | 'skin') {
    super('NOT_FOUND', `The ${missing} is not in the library.`);
    this.missing = missing;
  }
}

/**
 * The skins the export of `job` fails without: those of the playfields, and of the failure
 * effects, skin elements and game sounds it draws and plays.
 */
function loadedSkins(job: ExportJob): string[] {
  const { drawn, elementsOnly, sounds } = skinEnvironmentsOf(
    job.timeline,
    jobStyles(job.look.stylePacks),
  );
  return [
    ...playfieldClipsOf(job.timeline).map((clip) => clip.look.skinId),
    ...[...drawn, ...elementsOnly].map((environment) => environment.skinId),
    ...sounds,
  ];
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
  const difficulty = jobDifficulty(job, sets);
  if (!difficulty) throw new NotInLibraryError('beatmap');
  const known = new Set((await library.listSkins()).map((skin) => skin.id));
  if (loadedSkins(job).some((skinId) => !known.has(skinId))) throw new NotInLibraryError('skin');

  let fileNameValues: FileNameValues;
  if (source.kind === 'replay') {
    const replays = await library.listReplays(source.beatmap.md5);
    const replay = jobReplay(job, replays);
    if (!replay) throw new NotInLibraryError('replay');
    fileNameValues = playFileNameValues(difficulty, { replay, utcOffset: source.utcOffset });
  } else {
    fileNameValues = playFileNameValues(difficulty, {
      autoMods: source.mods,
      now,
      utcOffset: source.utcOffset,
    });
  }
  return {
    title: `${fileNameValues.player} – ${difficulty.title} [${difficulty.version}]`,
    fileNameValues: { ...fileNameValues, range: rangeToken(job.output.range) },
  };
}
