/** What a frame saved of the preview says it lacks of the osu! website, by what the frame shows. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CardPlaceJudge } from '@ord/core';
import { PerPlay, cardClipsOf, clipsOfPlay, elementClipsOf } from '@ord/core/edit';
import type { EditTimeline, PlayNumber } from '@ord/core/edit';
import { solidPng } from '../../../test-support/images.ts';
import { bridgeTo, fixture, quickClient } from '../../../test-support/website-application.ts';
import type { ClientSetup } from '../../../test-support/website-application.ts';
import { projectBoards } from '../src/playback/project-boards.ts';
import { loadFrame } from '../src/studio/preview/frame-load.ts';
import type { FrameHost } from '../src/studio/preview/frame-host.ts';
import { PlayScenesCache, loadPlayScenes } from '../src/studio/preview/play-scenes.ts';
import type { PlayScenes } from '../src/studio/preview/play-scenes.ts';
import { HORNS_PICTURES, LONG, servePictures, withHorns } from './character-pictures.ts';
import { withSecondPlay } from './clip-independence-world.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';
import { ROUTES, TARGET, openPlay, serve, timed } from './website-play.ts';

const NO_BOARD = 'The leaderboard is missing: its requests to the osu! website failed.';
const NO_PLAYER = 'The player’s data is missing: its request to the osu! website failed.';
const NO_FACES = 'Some profile pictures could not be downloaded: drawn with the players’ initials.';
const NO_BEST = 'The player’s best scores are missing: their request to the osu! website failed.';
const NO_COVER = 'Some covers or badges could not be downloaded: the cards are drawn without them.';
const DURING = 15_000;
let app: ClientSetup;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  app = quickClient();
  vi.spyOn(Date, 'now').mockImplementation(app.clock.now);
  serve(app);
  // The website has no pictures: none is lost, and none has to be drawn.
  vi.stubGlobal('window', { ord: bridgeTo(app, () => false) });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const fails = (route: string) => app.website.on(route, { status: 503, json: {} });
const never = new Promise<never>(() => {});

/** The time line of a new project with only the clips `keep` names. */
function only(keep: (type: string) => boolean, from = newTimeline()): EditTimeline {
  const timeline = structuredClone(from);
  for (const track of timeline.video) {
    track.clips = track.clips.filter((clip) =>
      keep(clip.kind === 'scene' ? clip.scene : clip.kind === 'element' ? clip.type : ''),
    );
  }
  return timeline;
}

type Feed = ReturnType<typeof openPlay>['feed'];

const drawnOf = (feed: Feed) => ({
  facts: FACTS,
  get widgets() {
    return { sources: feed.sources };
  },
});

const knownOf = (feed: Feed, told: (message: string) => string, sources = () => feed.sources) => ({
  feed,
  sources,
  told,
});

/** The preview of `timeline`, of which frames are saved. */
function previewOf(
  timeline: EditTimeline,
  judge?: CardPlaceJudge,
  sourcesOf: (play: PlayNumber, feed: Feed) => Feed['sources'] = (_play, feed) => feed.sources,
) {
  const { feed, setup, result } = openPlay({
    boards: (drawsPlace) =>
      projectBoards(clipsOfPlay(timeline, 1), 'horizontal', null, undefined, drawsPlace),
    ...(judge === undefined ? {} : { cardPlaces: () => judge }),
  });
  const other =
    timeline.others === undefined
      ? null
      : openPlay({ boards: () => projectBoards(clipsOfPlay(timeline, 2), 'horizontal', null) })
          .feed;
  const parts = {
    project: { timeline, absent: new Set(), offline: new Map(), media: [] },
    plays: new PerPlay(drawnOf(feed), other === null ? [] : [[2, drawnOf(other)]]),
    video: { width: 1280, height: 720, fps: 60, motionBlur: { enabled: false } },
  };
  const session = {
    widgetFeed: feed,
    get widgetSources() {
      return feed.sources;
    },
    result,
  };
  const cache = new PlayScenesCache({
    load: (signal) =>
      loadPlayScenes({
        setup,
        target: TARGET,
        signal,
        bestScores: true,
        session: () => session as never,
      }),
    source: () => session,
    board: () => feed.boardsVersion,
  });
  const host = {
    plays: new PerPlay(
      knownOf(
        feed,
        (message) => (other === null ? message : `First: ${message}`),
        () => sourcesOf(1, feed),
      ),
      other === null
        ? []
        : [
            [
              2,
              knownOf(
                other,
                (message) => `Second: ${message}`,
                () => sourcesOf(2, other),
              ),
            ],
          ],
    ),
    gone: () => false,
    read: () => parts,
    scenes: () => cache.playScenes(),
    cardPlaces: () => judge ?? feed.cardPlaces,
    waiting: () => {},
  } as unknown as FrameHost;
  return {
    async opened() {
      await timed(feed.settled);
      return (await timed(cache.playScenes())).value!;
    },
    load: (ms: number) => loadFrame(host, ms),
    async frameAt(ms: number) {
      const { warnings, scenes } = (await timed(loadFrame(host, ms))).value!;
      return { warnings, scenes: scenes as PlayScenes | null };
    },
  };
}

/** What a frame of `timeline` says it is drawn without, at `ms` of the video. */
const lacksAt = async (timeline: EditTimeline, ms: number, judge?: CardPlaceJudge) =>
  (await previewOf(timeline, judge).frameAt(ms)).warnings;

function duringResults(timeline: EditTimeline): number {
  const card = cardClipsOf(timeline).find((clip) => clip.scene === 'results')!;
  return card.start + card.duration / 2;
}

it('says nothing of a leaderboard that its card draws no place on', async () => {
  const alone = only((type) => type === 'results');
  expect(await lacksAt(alone, duringResults(alone), () => false)).toEqual([]);

  const beside = only((type) => type === 'results' || type === 'leaderboard');
  for (const clip of elementClipsOf(beside)) {
    clip.options = { ...clip.options, modsMode: 'custom', modsCombos: 'DT' };
  }
  expect(await lacksAt(beside, duringResults(beside), () => false)).toEqual([]);
});

it('says that its leaderboard is missing', async () => {
  fails(ROUTES.board);
  const timeline = only((type) => type === 'leaderboard');
  expect(await lacksAt(timeline, DURING)).toEqual([NO_BOARD]);
});

it('says whose leaderboard is missing, and only of a play that the frame shows', async () => {
  fails(ROUTES.board);
  const timeline = withSecondPlay(only((type) => type === 'leaderboard'));
  const [first] = elementClipsOf(timeline);
  const half = first!.duration / 2;
  const other = { ...structuredClone(first!), id: 'of-second', play: 2 as const };
  timeline.video.push({ ...timeline.video[0]!, id: 'other', transitions: [], clips: [other] });
  other.start += half;
  expect(await lacksAt(timeline, first!.start + half / 2)).toEqual([`First: ${NO_BOARD}`]);
  expect(await lacksAt(timeline, first!.start + half * 1.5)).toEqual([
    `First: ${NO_BOARD}`,
    `Second: ${NO_BOARD}`,
  ]);
  expect(await lacksAt(timeline, first!.start + half * 2.5)).toEqual([`Second: ${NO_BOARD}`]);
});

it.each([1, 2] as const)(
  'is drawn from one state of every play: asks again when the data of play %i changed meanwhile',
  async (changing) => {
    const timeline = withSecondPlay(only((type) => type === 'leaderboard'));
    const [first] = elementClipsOf(timeline);
    const other = { ...structuredClone(first!), id: 'of-second', play: 2 as const };
    timeline.video.push({ ...timeline.video[0]!, id: 'other', transitions: [], clips: [other] });
    let changes = 3;
    const preview = previewOf(timeline, undefined, (play, feed) =>
      play === changing && changes-- > 0 ? { ...feed.sources! } : feed.sources,
    );
    expect((await preview.frameAt(DURING)).warnings).toEqual([]);
    expect(changes).toBeLessThan(0);
    changes = Infinity;
    await expect(preview.frameAt(DURING)).rejects.toThrow();
  },
);

it.each([
  ['failed', () => fails(ROUTES.beatmap)],
  ['stayed silent', () => app.website.on(ROUTES.beatmap, () => never)],
])('says so too when the request for the beatmap %s', async (_, beatmap) => {
  beatmap();
  const timeline = only((type) => type === 'leaderboard');
  expect(await lacksAt(timeline, DURING)).toEqual([NO_BOARD]);
});

it('says nothing of what only another part of the video draws', async () => {
  fails(ROUTES.board);
  const timeline = only((type) => type === 'results' || type === 'leaderboard');
  expect(await lacksAt(timeline, duringResults(timeline), () => false)).toEqual([]);
  expect(await lacksAt(timeline, DURING, () => false)).toEqual([NO_BOARD]);
});

it('says that the player’s data is missing on its card', async () => {
  fails(ROUTES.player);
  const timeline = only((type) => type === 'results');
  expect(await lacksAt(timeline, duringResults(timeline), () => false)).toEqual([NO_PLAYER]);
});

it('says that a profile picture on its leaderboard could not be had', async () => {
  const [score] = (fixture('leaderboard') as { scores: { user: { avatar_url: string } }[] }).scores;
  const had = (url: string) => (url === score!.user.avatar_url ? null : false);
  vi.stubGlobal('window', { ord: bridgeTo(app, had) });
  const timeline = only((type) => type === 'leaderboard');
  for (const clip of elementClipsOf(timeline)) {
    clip.styleId = 'builtin:leaderboard.arc';
    clip.options = { avatars: true };
  }
  expect(await lacksAt(timeline, DURING)).toEqual([NO_FACES]);
});

it('is drawn with the best scores that were lost on opening and are had on saving', async () => {
  const answer = app.website.routes.get(ROUTES.best)!;
  fails(ROUTES.best);
  const timeline = only((type) => type === 'results');
  const preview = previewOf(timeline);
  expect((await preview.opened()).data.online!.topPlays).toHaveLength(0);
  const lost = await preview.frameAt(duringResults(timeline));
  expect(lost.warnings).toEqual([NO_BEST]);

  app.website.on(ROUTES.best, answer);
  await vi.advanceTimersByTimeAsync(31_000);
  const { warnings, scenes } = await preview.frameAt(duringResults(timeline));
  expect(warnings).toEqual([]);
  expect(scenes!.data.online!.topPlays).not.toHaveLength(0);
});

it('is drawn with the cover that was lost on opening and is had on saving', async () => {
  const url = 'https://assets.ppy.sh/user-profile-covers/61/made-up.jpg';
  const sha256 = 'e'.repeat(64);
  app.website.on(ROUTES.player, { json: { ...fixture('user'), cover: { url } } });
  let isHad = false;
  const answer = (asked: string) => asked === url && (isHad ? sha256 : null);
  vi.stubGlobal('window', { ord: bridgeTo(app, answer) });
  vi.stubGlobal('fetch', async () => new Response(solidPng(4, 2, [1, 2, 3, 255]).slice()));
  vi.stubGlobal('createImageBitmap', async () => ({ width: 4, height: 2, close: () => {} }));
  const timeline = only((type) => type === 'playerCard');
  const card = cardClipsOf(timeline)[0]!;
  const ms = card.start + card.duration / 2;
  expect(await lacksAt(timeline, ms)).toEqual([NO_COVER]);
  const preview = previewOf(timeline);
  expect((await preview.opened()).data.pictures).toEqual({});

  isHad = true;
  const { warnings, scenes } = await preview.frameAt(ms);
  expect(scenes!.data.pictures).toEqual({ [url]: sha256 });
  expect(warnings).toEqual([]);
});

describe('the pictures of a built-in style on a saved frame', () => {
  const horns = only((type) => type === 'character', withHorns(newTimeline(), DURING - 1000));
  const preview = () => previewOf(horns);

  it('are waited for, and held until the frame is drawn', async () => {
    let arrive = (): void => {};
    const served = servePictures({ arrived: new Promise((resolve) => (arrive = resolve)) });
    let loaded = false;
    const loading = preview()
      .load(DURING)
      .finally(() => (loaded = true));
    await vi.advanceTimersByTimeAsync(LONG);
    expect(loaded).toBe(false);
    arrive();
    const { value } = await timed(loading);
    expect(value!.warnings).toEqual([]);
    await vi.advanceTimersByTimeAsync(LONG);
    expect(served.open()).toBe(HORNS_PICTURES);
    value!.release();
    await vi.advanceTimersByTimeAsync(LONG);
    expect(served.open()).toBe(0);
  });

  it('fail the saving when they are not there', async () => {
    servePictures({ status: 404 });
    await expect(timed(preview().load(DURING))).rejects.toThrow(
      /^The files of a style are no longer kept \(builtin:character\.horns: .+\)\. Install the application again\.$/,
    );
    await vi.advanceTimersByTimeAsync(LONG);
  });
});
