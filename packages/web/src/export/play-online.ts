/** What the osu! website tells of a play for a job of it, waited for as long as the job waits in all. */

import { EXPORT_WEBSITE_WAIT_MS, clockRate, isMd5Hex } from '@ord/core';
import type { CardPlaceJudge, ExportLocal, ExportOnline, IpcRequest, IpcResponse } from '@ord/core';
import { cardClipsOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { bridge } from '../ipc.ts';
import { BoardPool } from '../playback/board-pool.ts';
import {
  NO_ONLINE,
  askOnlineParts,
  askThrough,
  loadAvatars,
  loadTopPlays,
  onlineReads,
} from '../playback/online-play.ts';
import type { Ask } from '../playback/online-play.ts';
import { PlayWebsite, isLost } from '../playback/play-website.ts';
import { projectBoardQueries } from '../playback/project-boards.ts';
import { loadPlayValues, widgetSources } from '../playback/widget-load.ts';
import type { WidgetPlayInput } from '../playback/widget-load.ts';
import { orUnjudged } from '../playback/widget-sources.ts';
import type { CardPlacesData, OwnPlay, WidgetFeed } from '../playback/widget-sources.ts';
import { scenePlayOf } from '../scenes/build-scene-data.ts';
import type { ExportPlay } from './export-play.ts';
import { jobLacks } from './job-lacks.ts';
import { drawnFaces, jobOnline, timelineNeedsScenes, within } from './job-online.ts';
import { cardPlacesOfPlay } from './play-card-places.ts';

/** How long a job a person waits for waits in all. */
const DIALOG_WAIT_MS = 30_000;

/** What a job keeps of the website. */
export interface JobOnline {
  readonly online: ExportOnline;
  /** The library's replays the leaderboards list; null when none does. */
  readonly local: ExportLocal | null;
  /** The boards kept are those of the cards that draw a place. */
  readonly drawsPlace: CardPlaceJudge | undefined;
  /** What the video is drawn without, one sentence each (`jobLacks`). */
  readonly lacks: readonly string[];
}

/** `ask` for the pictures of a job asking `website`, in the time it has left; `lost` gets the addresses of those not had. */
function pictureAsk(ask: Ask, website: PlayWebsite, lost: Set<string>): Ask {
  return async (channel, request) => {
    if (channel !== 'osuApi.pictures') return ask(channel, request);
    const { leftMs } = website;
    const answer = await ask(channel, {
      ...request,
      ...(leftMs === undefined ? {} : { withinMs: leftMs }),
    });
    const { urls } = request as IpcRequest<'osuApi.pictures'>;
    const hashes = answer as IpcResponse<'osuApi.pictures'> | null;
    urls.forEach((url, index) => {
      if ((hashes?.[index] ?? null) === null) lost.add(url);
    });
    return answer;
  };
}

/**
 * Everything `website` tells of `play` that the video of `timeline` (read once the play is known)
 * draws, with its pictures and the library's replays its boards list. `judge` says which cards draw
 * the play's place: the boards of the others are not asked for.
 */
async function loadJobOnline(
  website: PlayWebsite,
  play: Omit<OwnPlay, 'judgeCards'>,
  timelineNow: () => Readonly<EditTimeline>,
  judge: (told: CardPlacesData) => CardPlaceJudge | undefined,
): Promise<JobOnline> {
  const { asked, input, values, local } = play;
  const parts = await askOnlineParts(website, asked);
  const mods = input.mods.map((mod) => mod.acronym);
  const pool = new BoardPool(parts.beatmap, mods, input.client, website, local);
  const sources = widgetSources({ ...input, online: parts, boards: pool }, values);
  const timeline = timelineNow();
  const drawsPlace = judge({ sources, online: parts });
  const queries = projectBoardQueries(timeline, null, undefined, drawsPlace);
  const bestScores = () => loadTopPlays(website, parts.player);
  await Promise.all([pool.ensure(queries), timelineNeedsScenes(timeline) ? bestScores() : null]);
  const reads = onlineReads(website, asked);
  const boards = pool.exported(queries).map((board) => ({
    ...board,
    // Without the difficulty no board can be asked for.
    incomplete: board.incomplete || isLost(reads.beatmap),
  }));
  const lostPictures = new Set<string>();
  const ask = pictureAsk(askThrough(input.bridge), website, lostPictures);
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
    drawsPlace,
    lacks: jobLacks({ timeline, online, page }, { ...reads, lostPictures }),
  };
}

/** What a job of the playback on screen asks of it. */
export interface PreviewJob {
  /** Called when there is something to wait for, to say so. */
  waiting: () => void;
  /** Whether the playback asked of is still the one open; asked again after every wait. */
  open: () => boolean;
  timeline: () => Readonly<EditTimeline>;
  /** Which cards draw the play's place, as the preview judges them now. */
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
    const queries = projectBoardQueries(timeline(), null, undefined, cardPlaces());
    if (feed.waitsFor(queries) || feed.isWanting) waiting();
  }
  const own = await within(feed?.own ?? Promise.resolve(null), DIALOG_WAIT_MS);
  if (!open()) return 'closed';
  if (own === 'late') return 'loading';
  if (feed === null || own === null || feed.website === null) {
    const online = structuredClone(NO_ONLINE) as ExportOnline;
    return { online, local: null, drawsPlace: cardPlaces(), lacks: [] };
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

/** What a job of the replay on the difficulty `beatmap` keeps that is made without a playback, as on the command line. */
export async function replayOnline(
  replayId: string,
  beatmap: { setId: string; md5: string },
  timeline: Readonly<EditTimeline>,
  played: ExportPlay,
): Promise<JobOnline> {
  const { data, rules, replay, startTime } = played.play;
  const { md5 } = beatmap;
  const playerName = played.replayInfo?.playerName ?? '';
  const asked = { md5, playerName };
  const website = new PlayWebsite(bridge()).forJob(EXPORT_WEBSITE_WAIT_MS);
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
    () => timeline,
    cards.length === 0 ? () => undefined : judge,
  );
}
