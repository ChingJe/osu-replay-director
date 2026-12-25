/**
 * What the export queue shows of a job and the values of its file name tokens, read from the
 * library: the beatmap's metadata, and for a replay its header (player, mods, accuracy, pp,
 * date). Shared by the desktop application and the command line.
 */

import {
  jobDifficulty,
  jobPlays,
  jobReplay,
  jobStyles,
  messageOfPlay,
  playFileNameValues,
  rangeToken,
} from '@ord/core';
import type { ExportJob, FileNameValues } from '@ord/core';
import { clipsOfPlay, playfieldClipsOf, playsOf, skinEnvironmentsOf } from '@ord/core/edit';
import type { PlayNumber } from '@ord/core/edit';
import { OrdError } from '../errors.ts';
import type { LibraryService } from '../library/library.ts';

const notInLibrary = (missing: string): string => `The ${missing} is not in the library.`;

/** NOT_FOUND for a job whose beatmap, replay or skin is not in the library, naming which. */
export class NotInLibraryError extends OrdError {
  readonly missing: 'beatmap' | 'replay' | 'skin';

  /** `message` says it; made here when left out. */
  constructor(missing: 'beatmap' | 'replay' | 'skin', message = notInLibrary(missing)) {
    super('NOT_FOUND', message);
    this.missing = missing;
  }
}

/**
 * The skins the export of `job` fails without for the clips of `play`: those of the playfields,
 * and of the failure effects, skin elements and game sounds it draws and plays.
 */
function loadedSkins(job: ExportJob, play: PlayNumber): string[] {
  const clips = clipsOfPlay(job.timeline, play);
  const { drawn, elementsOnly, sounds } = skinEnvironmentsOf(clips, jobStyles(job.look.stylePacks));
  return [
    ...playfieldClipsOf(clips).map((clip) => clip.look.skinId),
    ...[...drawn, ...elementsOnly].map((environment) => environment.skinId),
    ...sounds,
  ];
}

/**
 * The title and file name values of `job`, those of its first play. Rejects with a
 * {@link NotInLibraryError} when its beatmap, a replay or a skin is not in the library. `now` dates
 * Auto's videos.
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
  const lacks = (missing: 'replay' | 'skin', play: PlayNumber): NotInLibraryError =>
    new NotInLibraryError(missing, messageOfPlay(job, play, notInLibrary(missing)));
  const plays = playsOf(job.timeline);
  for (const play of plays) {
    if (loadedSkins(job, play).some((skinId) => !known.has(skinId))) throw lacks('skin', play);
  }
  // Every play is of one difficulty.
  const replays = plays.some((play) => jobPlays(job).of(play).source.kind === 'replay')
    ? await library.listReplays(source.beatmap.md5)
    : [];
  for (const play of plays) {
    const own = jobPlays(job).of(play);
    if (own.source.kind === 'replay' && !jobReplay(own, replays)) throw lacks('replay', play);
  }

  const { utcOffset } = source;
  const fileNameValues = playFileNameValues(
    difficulty,
    source.kind === 'replay'
      ? { replay: jobReplay(job, replays)!, utcOffset }
      : { autoMods: source.mods, now, utcOffset },
  );
  return {
    title: `${fileNameValues.player} – ${difficulty.title} [${difficulty.version}]`,
    fileNameValues: { ...fileNameValues, range: rangeToken(job.output.range) },
  };
}
