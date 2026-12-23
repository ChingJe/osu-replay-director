/** What a frame saved of the preview says it lacks of the osu! website, by what the frame shows. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CardPlaceJudge } from '@ord/core';
import { cardClipsOf, elementClipsOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { bridgeTo, fixture, quickClient } from '../../../test-support/website-application.ts';
import type { ClientSetup } from '../../../test-support/website-application.ts';
import { projectBoards } from '../src/playback/project-boards.ts';
import { loadFrame } from '../src/studio/preview/frame-load.ts';
import type { FrameHost } from '../src/studio/preview/frame-host.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';
import { ROUTES, openPlay, serve, timed } from './website-play.ts';

const NO_BOARD = 'The leaderboard is missing: its requests to the osu! website failed.';
const NO_PLAYER = 'The player’s data is missing: its request to the osu! website failed.';
const NO_FACES = 'Some profile pictures could not be downloaded: drawn with the players’ initials.';
const DURING = 15_000;
let app: ClientSetup;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  app = quickClient();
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
function only(keep: (type: string) => boolean): EditTimeline {
  const timeline = structuredClone(newTimeline());
  for (const track of timeline.video) {
    track.clips = track.clips.filter((clip) =>
      keep(clip.kind === 'scene' ? clip.scene : clip.kind === 'element' ? clip.type : ''),
    );
  }
  return timeline;
}

/** What a frame of `timeline` says it is drawn without, at `ms` of the video. */
async function lacksAt(
  timeline: EditTimeline,
  ms: number,
  judge?: CardPlaceJudge,
): Promise<readonly string[]> {
  const { feed } = openPlay({
    boards: (drawsPlace) => projectBoards(timeline, null, undefined, drawsPlace),
    ...(judge === undefined ? {} : { cardPlaces: () => judge }),
  });
  const parts = {
    project: { timeline, absent: new Set(), offline: new Map(), media: [] },
    facts: FACTS,
    video: { width: 1280, height: 720, fps: 60, motionBlur: { enabled: false } },
    get widgets() {
      return { sources: feed.sources };
    },
  };
  const host = {
    feed,
    sources: () => feed.sources,
    gone: () => false,
    read: () => parts,
    scenes: async () => null,
    cardPlaces: () => judge ?? feed.cardPlaces,
    waiting: () => {},
  } as unknown as FrameHost;
  const { value } = await timed(loadFrame(host, ms));
  return value!.warnings;
}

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
