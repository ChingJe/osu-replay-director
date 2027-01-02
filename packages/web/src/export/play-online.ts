/** What the osu! website tells of a play for a job of it, waited for as long as the job waits in all. */

import {
  WEBSITE_SCORES,
  EXPORT_WEBSITE_WAIT_MS,
  clockRate,
  isMd5Hex,
  withScoresFrom,
} from '@ord/core';
import type {
  CardPlaceJudge,
  ExportLocal,
  ExportOnline,
  KeptWebsite,
  UnsetScoresFrom,
} from '@ord/core';
import { cardClipsOf, shapeOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { bridge } from '../ipc.ts';
import { BoardPool } from '../playback/board-pool.ts';
import { askingKept } from '../playback/kept-website.ts';
import {
  NO_ONLINE,
  askOnlineParts,
  askThrough,
  loadAvatars,
  loadTopPlays,
  notingLost,
  onlineReads,
} from '../playback/online-play.ts';
import type { Ask } from '../playback/online-play.ts';
import { PlayWebsite } from '../playback/play-website.ts';
import { projectBoardQueries } from '../playback/project-boards.ts';
import { loadPlayValues, widgetSources } from '../playback/widget-load.ts';
import type { WidgetPlayInput } from '../playback/widget-load.ts';
import { orUnjudged } from '../playback/feed-widgets.ts';
import type { CardPlacesData, OwnPlay, WidgetFeed } from '../playback/widget-sources.ts';
import { scenePlayOf } from '../scenes/build-scene-data.ts';
import type { ExportPlay } from './export-play.ts';
import { jobLacks } from './job-lacks.ts';
import {
  asksBestScores,
  drawnFaces,
  jobOnline,
  timelineNeedsScenes,
  within,
} from './job-online.ts';
import { cardPlacesOfPlay } from './play-card-places.ts';

/** How long a job a person waits for waits in all. */
const DIALOG_WAIT_MS = 30_000;

export interface JobOnline {
  readonly online: ExportOnline;
  /** The library's replays the leaderboards list; null when none does. */
  readonly local: ExportLocal | null;
  /** What a leaderboard nobody chose a source for lists. */
  readonly unsetScoresFrom: UnsetScoresFrom;
  /** The boards kept are those of the cards that draw a place. */
  readonly drawsPlace: CardPlaceJudge | undefined;
  /** What the video is drawn without, one sentence each (`jobLacks`). */
  readonly lacks: readonly string[];
}

/** `ask`, which waits for pictures no longer than `website` has left. */
function inTimeOf(website: PlayWebsite, ask: Ask): Ask {
  return (channel, request) => {
    const { leftMs } = website;
    return channel !== 'osuApi.pictures' || leftMs === undefined
      ? ask(channel, request)
      : ask(channel, { ...request, withinMs: leftMs });
  };
}

/**
 * Everything `website` tells of `play` that the video of `project` draws, with its pictures and
 * the library's replays its boards list. `judge` says which cards draw the play's place: the boards
 * of the others are not asked for.
 */
async function loadJobOnline(
  website: PlayWebsite,
  play: Omit<OwnPlay, 'judgeCards'>,
  project: Readonly<EditTimeline>,
  judge: (told: CardPlacesData) => CardPlaceJudge | undefined,
): Promise<JobOnline> {
  const { asked, input, values, local } = play;
  const [parts] = await Promise.all([askOnlineParts(website, asked), website.learnState()]);
  // Named once: what is loaded, kept and drawn is of the same source whatever changes meanwhile.
  const { unsetScoresFrom } = website;
  const timeline = withScoresFrom(project, unsetScoresFrom);
  const mods = input.mods.map((mod) => mod.acronym);
  const pool = new BoardPool(parts.beatmap, mods, input.client, website, local);
  const sources = widgetSources({ ...input, online: parts, boards: pool }, values);
  const drawsPlace = judge({ sources, online: parts });
  const queries = projectBoardQueries(timeline, shapeOf(timeline), null, undefined, drawsPlace);
  const bestScores = () => loadTopPlays(website, parts.player);
  const showsBest = timelineNeedsScenes(timeline) && asksBestScores(timeline);
  await Promise.all([pool.ensure(queries), showsBest ? bestScores() : null]);
  const reads = onlineReads(website, asked);
  const boards = pool.exported(queries, reads.beatmap);
  const lostPictures = new Set<string>();
  const timed = inTimeOf(website, askThrough(input.bridge));
  const ask = notingLost(
    askingKept(() => website.kept, timed),
    lostPictures,
  );
  const faces = drawnFaces(timeline);
  const [avatars, told] = await Promise.all([
    loadAvatars(ask, {
      player: faces.player ? parts.player : null,
      scores: faces.board ? pool.knownScores(queries) : [],
    }),
    jobOnline(ask, parts, bestScores, boards, timeline, scenePlayOf(sources)),
  ]);
  const online = { ...told, avatars };
  const page = sources.playText?.beatmap_url ?? '';
  return {
    online,
    local: pool.exportedLocal(queries),
    unsetScoresFrom,
    drawsPlace,
    lacks: jobLacks({ timeline, online, page }, { ...reads, lostPictures }),
  };
}

export interface PreviewJob {
  waiting: () => void;
  /** Whether the playback asked of is still the one open; asked again after every wait. */
  open: () => boolean;
  timeline: Readonly<EditTimeline>;
  cardPlaces: () => CardPlaceJudge | undefined;
}

/**
 * What a job made in the export dialog keeps, asked again of the website where the playback of
 * `feed` was told nothing or an expired answer; the playback shows what came. `'loading'` when the
 * play's own values are not there in that time, `'closed'` when the playback was closed or replaced
 * meanwhile: no job is made of a playback no longer shown.
 */
export async function previewJobOnline(
  feed: Pick<WidgetFeed, 'own' | 'website' | 'waitsFor' | 'isWanting' | 'shows' | 'take'> | null,
  { waiting, open, timeline, cardPlaces }: PreviewJob,
): Promise<JobOnline | 'loading' | 'closed'> {
  const began = performance.now();
  if (feed !== null) {
    const queries = projectBoardQueries(timeline, shapeOf(timeline), null, undefined, cardPlaces());
    if (feed.waitsFor(queries) || feed.isWanting) waiting();
  }
  const own = await within(feed?.own ?? Promise.resolve(null), DIALOG_WAIT_MS);
  if (!open()) return 'closed';
  if (own === 'late') return 'loading';
  if (feed === null || own === null || feed.website === null) {
    const online = structuredClone(NO_ONLINE) as ExportOnline;
    return {
      online,
      local: null,
      unsetScoresFrom: WEBSITE_SCORES,
      drawsPlace: cardPlaces(),
      lacks: [],
    };
  }
  const website = feed.website.forJob(DIALOG_WAIT_MS - (performance.now() - began));
  const told = await loadJobOnline(website, own, timeline, (data) => {
    // The preview judges by the play's scenes too, where it draws what the job is told.
    const shown = feed.shows(data.online) ? cardPlaces() : undefined;
    return shown ?? own.judgeCards?.(data);
  });
  if (!open()) return 'closed';
  feed.take(website).catch((error: unknown) => {
    console.error('The preview cannot show what the job was told:', error);
  });
  return told;
}

/**
 * What a job of the replay on the difficulty `beatmap` keeps that is made without a playback, as
 * on the command line; `kept` is the website's data the project keeps.
 */
export async function replayOnline(
  replayId: string,
  beatmap: { setId: string; md5: string },
  timeline: Readonly<EditTimeline>,
  played: ExportPlay,
  kept?: KeptWebsite,
): Promise<JobOnline> {
  const { data, rules, replay, startTime } = played.play;
  const { md5 } = beatmap;
  const playerName = played.replayInfo?.playerName ?? '';
  const asked = { md5, playerName };
  const asker = new PlayWebsite(bridge());
  asker.keeping(() => kept);
  const website = asker.forJob(EXPORT_WEBSITE_WAIT_MS);
  // Asked while the values are worked out: whoever asks again gets the same answer.
  void askOnlineParts(website, asked);
  const cards = cardClipsOf(timeline);
  const input: WidgetPlayInput = {
    bridge: bridge(),
    beatmapKey: beatmap,
    parsed: data.parsed,
    beatmap: data.beatmap,
    client: rules.client,
    mods: rules.mods,
    clockRate: clockRate(rules.mods),
    introStart: startTime,
    events: played.events,
    playerName,
    playedAt: replay?.timestamp ?? null,
    utcOffset: null,
    skinName: '',
    // Only the covers of the best scores around the play's own place need its pp.
    performance: cards.some((card) => card.scene === 'results'),
  };
  const local = isMd5Hex(md5) ? { md5, playedId: replayId, ask: askThrough(bridge()) } : null;
  const values = await loadPlayValues(input);
  const judge = orUnjudged((told) =>
    cardPlacesOfPlay({ ...told, play: played.play, result: played.result }),
  );
  return loadJobOnline(
    website,
    { asked, input, values, local },
    timeline,
    cards.length === 0 ? () => undefined : judge,
  );
}
