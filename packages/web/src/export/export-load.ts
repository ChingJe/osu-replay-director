/**
 * Loads what an export draws (`loadExport`): the job's pictures (the files of its elements and
 * the website's pictures it lists), the job's play and the facts its time line is drawn
 * from, what the information widgets show, and the scene data and the player's avatar when the
 * time line shows scenes. What the osu! website told of the play is the job's (`ExportJob.online`):
 * the export asks the website nothing.
 *
 * A file of the job that is not in the library is not a failure: the video draws a placeholder
 * where it would show and its sound is silent (`findOfflineMedia`).
 */

import {
  DEFAULT_BOARD_QUERY,
  findListed,
  findOfflineMedia,
  frameCount,
  jobPlays,
  messageOfPlay,
  offlineWarning,
} from '@ord/core';
import {
  PerPlay,
  clipsOfPlay,
  elementClipsOf,
  primaryPlayfieldLook,
  timelineEnd,
} from '@ord/core/edit';
import type { EditTimeline, OtherPlay, PlayFacts, PlayNumber } from '@ord/core/edit';
import type {
  AssetRef,
  AvatarRef,
  BoardQuery,
  ExportJob,
  JobPlay,
  OfflineMedia,
  PictureRef,
  SceneData,
  WidgetSources,
} from '@ord/core';
import { isAudioType } from '../assets/audio-files.ts';
import { call } from '../ipc.ts';
import { skinNames } from '../library/skin-name.ts';
import { currentStyles, setInstalledPacks } from '../render/pack/installed-packs.ts';
import { preparePacks } from '../render/pack/pack-resources.ts';
import { MissingPicture, windowAssetMedia } from '../render/media/asset-media.ts';
import { HeldFlags } from '../render/media/held-flags.ts';
import { flagCodesOf } from './clip-media.ts';
import { loadWidgetSources } from '../playback/widget-load.ts';
import { avatarOf, pictureUrl } from '../render/media/pictures.ts';
import { sceneDataFor } from '../scenes/build-scene-data.ts';
import { BoardPool } from '../playback/board-pool.ts';
import { lacksCardRows, missingCardBoards } from './card-boards.ts';
import { boardLacks } from './job-lacks.ts';
import { ExportFailure } from './export-failure.ts';
import { PlayLoadError, SkinLoadError } from '../playback/load.ts';
import { skinFailure } from './skin-failure.ts';
import { exportPlayFacts, loadExportPlay } from './export-play.ts';
import type { ExportPlay } from './export-play.ts';
import { playSceneInput } from './scene-play.ts';

export interface LoadedPlay {
  readonly play: ExportPlay;
  /** What the time line is drawn from: the play's extent and speed (the song's length is not known here, and not read). */
  readonly facts: PlayFacts;
  readonly widgets: WidgetSources;
  /** A message about this play as the user is told it: with whose it is, where there are two. */
  readonly told: (message: string) => string;
}

/** Everything loaded for one export (the beatmap, skin, replay frames, pp, scene data). */
export interface LoadedExport {
  readonly job: ExportJob;
  readonly plays: PerPlay<LoadedPlay>;
  /** The video's length, ms (`timelineEnd`), whole whatever the job's range. */
  readonly durationMs: number;
  /** The index of the first frame the export draws (the range's start, else 0). */
  readonly firstFrame: number;
  /** How many frames it draws (`frameCount` of the range, else of the video). */
  readonly frameCount: number;
  /** The files that are missing and what uses them. */
  readonly offline: OfflineMedia;
  /** The hashes of all the job's files the library does not have (used or not). */
  readonly absent: ReadonlySet<string>;
  /**
   * What the scenes show of the first play (`data`, and `dataFor` for a card that ranks the play among a board of
   * its own); null when the time line has none.
   */
  readonly scenes: {
    readonly data: SceneData;
    readonly dataFor: (query: Readonly<BoardQuery>) => SceneData;
  } | null;
  /** Where the player's avatar is (`ord://picture/…`), for the scenes; null without one. */
  readonly avatarUrl: string | null;
  /** What the video draws otherwise than the job says (a lost picture), for the user. */
  readonly warnings: readonly string[];
  /**
   * Lets go of the pictures of the job's elements and the website's (loaded into the window's
   * asset media, where the HUD and the cards draw them from); whoever loaded the export calls it
   * when the export ends.
   */
  readonly releasePictures: () => void;
}

/** Whether the time line shows scenes (which need the scene data). */
function hasScenes(timeline: Readonly<Pick<EditTimeline, 'video'>>): boolean {
  return timeline.video.some((track) => track.clips.some((clip) => clip.kind === 'scene'));
}

/**
 * Whether the export shows anything the pp calculator gives: an element clip in a
 * style that needs it (core's `StyleDefinition.needs`: the pp, the stars, the strain graph, the
 * leaderboard), or a scene (the cards show the stars and the pp). Without it the export does not
 * ask for pp at all.
 */
export function exportNeedsPerformance(timeline: Readonly<Pick<EditTimeline, 'video'>>): boolean {
  const needs = elementClipsOf(timeline).some(
    (clip) => currentStyles().get(clip.styleId)?.needs.includes('performance') === true,
  );
  return needs || hasScenes(timeline);
}

/** The pictures loaded for an export, and what lets go of them. */
export interface LoadedPictures {
  release: () => void;
  /** The job's profile pictures that are kept (a lost one's player gets their initial). */
  avatars: AvatarRef[];
  /** The other pictures of the website that are kept (a card is drawn without a lost one). */
  website: PictureRef[];
  /** Why the video draws less than the job names (a lost picture), for the user. */
  warnings: string[];
  /** The hashes of the files that are not in the library. */
  absent: Set<string>;
}

/**
 * The hashes of the library's files to use; null when it cannot be asked. A file the library only
 * points to counts when its original is there as it was linked (looked at now, when the export starts).
 */
async function libraryHashes(): Promise<Set<string> | null> {
  try {
    const assets = await call('assets.list', {});
    const linked = assets.filter((asset) => asset.linked === true).map((asset) => asset.sha256);
    const states = linked.length === 0 ? [] : await call('media.status', { keys: linked });
    const unusable = new Set(
      states.filter((status) => status.state !== 'ok').map((status) => status.key),
    );
    return new Set(
      assets.filter((asset) => !unusable.has(asset.sha256)).map((asset) => asset.sha256),
    );
  } catch (error) {
    console.warn('The files of the library could not be listed.', error);
    return null;
  }
}

/**
 * Loads the files of the job's elements that the library has, so that every frame draws them. A
 * file it lacks is left out (`absent`): the video draws a placeholder for it. One that goes
 * while loading is found out one file at a time.
 */
async function loadFiles(assets: readonly AssetRef[], absent: Set<string>): Promise<() => void> {
  const media = windowAssetMedia();
  // Sound files are not drawn: the mix reads them (`mixMediaOf`).
  const wanted = assets.filter((asset) => !absent.has(asset.sha256) && !isAudioType(asset.type));
  try {
    return await media.load(wanted);
  } catch (error) {
    if (!(error instanceof MissingPicture)) throw error;
  }
  const releases: (() => void)[] = [];
  for (const asset of wanted) {
    try {
      releases.push(await media.load([asset]));
    } catch (error) {
      if (!(error instanceof MissingPicture)) {
        for (const release of releases) release();
        throw error;
      }
      absent.add(asset.sha256);
    }
  }
  return () => {
    for (const release of releases) release();
  };
}

/** What the export tells of the website's pictures that are no longer kept; none when all are. */
function lostPictures(avatars: number, others: number): string[] {
  const cleared = 'no longer kept (the osu! API cache was cleared)';
  const warnings: string[] = [];
  if (avatars > 0) {
    warnings.push(
      `${avatars === 1 ? 'A profile picture was' : `${avatars} profile pictures were`} ${cleared}: drawn with the players’ initials.`,
    );
  }
  if (others > 0) {
    warnings.push(
      `${others === 1 ? 'A cover or badge was' : `${others} covers and badges were`} ${cleared}: the cards are drawn without ${others === 1 ? 'it' : 'them'}.`,
    );
  }
  return warnings;
}

type WebsitePictures = Pick<LoadedPictures, 'release' | 'avatars' | 'website' | 'warnings'>;

async function loadWebsitePictures(
  online: Pick<ExportJob['online'], 'avatars' | 'pictures'>,
): Promise<WebsitePictures> {
  const media = windowAssetMedia();
  const avatars = await media.loadWebsite(online.avatars);
  try {
    const others = await media.loadWebsite(online.pictures);
    return {
      release: () => {
        avatars.release();
        others.release();
      },
      avatars: avatars.loaded,
      website: others.loaded,
      warnings: lostPictures(avatars.lost.length, others.lost.length),
    };
  } catch (error) {
    avatars.release();
    throw error;
  }
}

/** Loads the flags of `codes`, so that no frame is drawn before one; returns their release. */
async function loadFlags(codes: readonly string[]): Promise<() => void> {
  const flags = new HeldFlags(windowAssetMedia());
  for (const code of codes) flags.picture(code);
  await flags.settle();
  return () => flags.release();
}

/**
 * Loads the pictures of the job's elements, the website's it lists (profile pictures, covers,
 * badges) and the flags, so that every frame draws them. A file of an element that is not in the
 * library any more does not fail the job (see `findOfflineMedia`). A picture of the website no
 * longer kept (cleared cache) is drawn as the preview draws a missing one, and said in a warning.
 */
export async function loadPictures(job: {
  readonly look: { readonly assets: readonly AssetRef[] };
  readonly online: Pick<ExportJob['online'], 'avatars' | 'pictures'>;
  readonly flags: readonly string[];
}): Promise<LoadedPictures> {
  const present = await libraryHashes();
  const absent = new Set(
    present === null
      ? []
      : job.look.assets.map((asset) => asset.sha256).filter((hash) => !present.has(hash)),
  );
  const releaseFiles = await loadFiles(job.look.assets, absent);
  try {
    const website = await loadWebsitePictures(job.online);
    const releaseFlags = await loadFlags(job.flags);
    return {
      ...website,
      release: () => {
        releaseFiles();
        website.release();
        releaseFlags();
      },
      absent,
    };
  } catch (error) {
    releaseFiles();
    throw error;
  }
}

/** What the export tells when a card that draws its place has no board in its job: it is drawn without it. */
const MISSING_CARD_BOARD_MESSAGE =
  'A card that shows the play’s place has no leaderboard in this job: it is drawn without its place.';

/** What the export tells when a card that draws its place lists replays of the library and its job keeps none. */
const MISSING_CARD_ROWS_MESSAGE =
  'A card that shows the play’s place lists replays of the library that this job does not keep: it is drawn without them.';

/**
 * Loads the job's pictures, replay or Auto, beatmap, skin, pp and scene data, and works out
 * which frames it draws and which files are missing.
 */
export async function loadExport(job: ExportJob): Promise<LoadedExport> {
  // The render window draws the packs the job carries, whatever is installed in the studio.
  setInstalledPacks(job.look.stylePacks);
  const prepared = await preparePacks(job.look.stylePacks);
  if (prepared.missing.length > 0) {
    // A pack removed since the job was queued: the video would draw its elements wrongly.
    throw new ExportFailure(
      `The files of a style pack this job uses are no longer kept (${prepared.missing.join(', ')}); install the pack again to export it.`,
    );
  }
  const packProblems = prepared.problems;
  const flags = flagCodesOf(
    job.timeline,
    jobPlays(job)
      .all()
      .map(({ online }) => online.player),
  );
  const pictures = await loadPictures({ ...job, flags });
  const releases = [pictures.release];
  const release = (): void => {
    for (const each of releases) each();
  };
  try {
    const others: [OtherPlay, WebsitePictures][] = [];
    for (const { play, online } of job.others ?? []) {
      const own = await loadWebsitePictures(online);
      releases.push(own.release);
      others.push([play, own]);
    }
    const website = new PerPlay<WebsitePictures>(pictures, others);
    const offline = findOfflineMedia(job, (hash) => !pictures.absent.has(hash));
    // What the website told of a play is the job's, with the pictures still kept.
    const kept = jobPlays(job).map((own, play) => {
      const { avatars, website: rest } = website.of(play);
      return { ...own, online: { ...own.online, avatars, pictures: rest } };
    });
    const parts = await loadExportParts(job, kept, offline, pictures.absent);
    const missing = offlineWarning(offline);
    const styles = currentStyles();
    const unranked =
      parts.scenes === null
        ? []
        : missingCardBoards(job.timeline, job.online, parts.scenes.data, styles);
    const unlisted =
      parts.scenes !== null && lacksCardRows(job.timeline, job.local, parts.scenes.data, styles);
    const cards = [
      ...(unranked.length === 0 ? [] : [MISSING_CARD_BOARD_MESSAGE]),
      ...(unlisted ? [MISSING_CARD_ROWS_MESSAGE] : []),
    ];
    const toldOf = (of: (play: PlayNumber) => readonly string[]): string[] =>
      parts.plays
        .map(({ told }, play) => of(play).map(told))
        .all()
        .flat();
    return {
      ...parts,
      warnings: [
        ...(missing === null ? [] : [missing]),
        ...toldOf((play) => website.of(play).warnings),
        ...packProblems,
        ...toldOf((play) => (play === 1 ? cards : [])),
        ...toldOf((play) => boardLacks(kept.of(play).online.boards)),
      ],
      releasePictures: release,
    };
  } catch (error) {
    release();
    throw error;
  }
}

/** The player of `source` as the library lists its replay; null where it does not tell. */
async function listedPlayer(source: ExportJob['source']): Promise<string | null> {
  if (source.kind !== 'replay') return null;
  try {
    const replays = await call('library.listReplays', { beatmapMd5: source.beatmap.md5 });
    return findListed(replays, source.replayId)?.playerName ?? null;
  } catch {
    return null;
  }
}

/**
 * Loads `number` of `job`, which keeps `own` of it, with the part of the time line that is its own.
 * `beside`: the first play, for another one.
 */
async function loadPlayOf(
  job: ExportJob,
  number: PlayNumber,
  own: JobPlay,
  beside?: LoadedPlay,
): Promise<LoadedPlay> {
  const { source, online } = own;
  const timeline = clipsOfPlay(job.timeline, number);
  const look = primaryPlayfieldLook(timeline);
  const play = await loadExportPlay({ source, look }, beside?.play).catch(
    async (error: unknown) => {
      const player = job.others === undefined ? null : await listedPlayer(source);
      const told = (message: string): string => messageOfPlay(job, number, message, player);
      if (error instanceof SkinLoadError) {
        throw skinFailure(await skinNames(), look.skinId, error, told);
      }
      if (job.others !== undefined && error instanceof PlayLoadError) {
        throw new PlayLoadError(told(error.message), { cause: error });
      }
      throw error;
    },
  );
  const { replayInfo, events } = play;
  const { data, rules, replay, startTime } = play.play;
  const playerName = replay === null ? 'Auto' : (replayInfo?.playerName ?? replay.playerName ?? '');
  const told = (message: string): string => messageOfPlay(job, number, message, playerName);
  if (Math.abs(job.timeline.clockRate - play.extent.clockRate) > 1e-9) {
    throw new ExportFailure(
      told(
        'The time line of this export was made for another speed of the play than the play has.',
      ),
    );
  }
  const boards = new BoardPool(
    online.beatmap,
    rules.mods.map((mod) => mod.acronym),
    rules.client,
  );
  boards.seed(online.boards, own.local ?? null);
  const names = await skinNames();
  const widgets = await loadWidgetSources({
    bridge: window.ord!,
    beatmapKey: source.beatmap,
    parsed: data.parsed,
    beatmap: data.beatmap,
    client: rules.client,
    mods: rules.mods,
    clockRate: play.extent.clockRate,
    introStart: startTime,
    events,
    playerName,
    // The job's own date of an Auto play, so that every export of it writes the same `{date}`,
    // in the zone of the computer the job was made on.
    playedAt: replay !== null ? replay.timestamp : source.kind === 'auto' ? source.playedAt : null,
    utcOffset: source.utcOffset,
    skinName: names.get(look.skinId) ?? '',
    skinNames: names,
    online,
    performance: exportNeedsPerformance(timeline),
    boards,
  });
  // The song's length is not read by the plan or the schedule (only a new time line is built with it).
  return { play, facts: exportPlayFacts(play), widgets, told };
}

async function loadExportParts(
  job: ExportJob,
  kept: PerPlay<JobPlay>,
  offline: OfflineMedia,
  absent: ReadonlySet<string>,
): Promise<Omit<LoadedExport, 'releasePictures' | 'warnings'>> {
  const { timeline } = job;
  const first = await loadPlayOf(job, 1, kept.first);
  const others: [OtherPlay, LoadedPlay][] = [];
  for (const { play } of job.others ?? []) {
    others.push([play, await loadPlayOf(job, play, kept.of(play), first)]);
  }
  let scenes: LoadedExport['scenes'] = null;
  let avatarUrl: string | null = null;
  if (hasScenes(timeline)) {
    const { online } = kept.first;
    const avatar = avatarOf(first.widgets, online.player?.userId);
    avatarUrl = avatar === null ? null : pictureUrl(avatar);
    const dataFor = sceneDataFor({
      widgets: first.widgets,
      ...playSceneInput(first.play, job.source.utcOffset),
      onlineBeatmap: online.beatmap,
      topPlays: online.topPlays,
      pictures: online.pictures,
    });
    scenes = { data: dataFor(DEFAULT_BOARD_QUERY), dataFor };
  }
  const durationMs = timelineEnd(timeline);
  const { range } = job.output;
  const start = range === null ? 0 : Math.min(range.start, durationMs);
  const end = range === null ? durationMs : Math.min(range.end, durationMs);
  const { fps } = job.video;
  return {
    job,
    plays: new PerPlay(first, others),
    durationMs,
    firstFrame: Math.round((start * fps) / 1000),
    frameCount: frameCount(Math.max(0, end - start), fps),
    offline,
    absent,
    scenes,
    avatarUrl,
  };
}
