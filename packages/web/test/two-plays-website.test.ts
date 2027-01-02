/** The website's data of a project of two plays: what it keeps of each player, and what lacks it. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BOARD_QUERY, readKeptWebsite } from '@ord/core';
import type { BoardQuery, KeptWebsite, OrdBridge } from '@ord/core';
import { clipsOfPlay, elementClipsOf } from '@ord/core/edit';
import { DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { withoutOthers } from '../src/project/project.ts';
import { facts } from '../../core/test/edit-fixtures.ts';
import { newVideo } from '../../core/test/two-plays-fixtures.ts';
import {
  bridgeTo,
  fixture,
  makeTempRoot,
  removeTempRoot,
  setupClient,
} from '../../../test-support/website-application.ts';
import type { ClientSetup } from '../../../test-support/website-application.ts';
import { quietFor, until } from '../../../test-support/timing.ts';
import { mergeKept, newSince, toAdd, toKeep, unkeptUrls } from '../src/playback/kept-collect.ts';
import { isGrownFrom, keptPlayerOf } from '../src/playback/kept-website.ts';
import { clipBoards } from './clip-boards.ts';
import { serve } from './website-play.ts';
import { idle, openStudio, studioOn } from './website-studio.ts';
import type { Studio } from './website-studio.ts';

vi.mock('../src/page-log.ts', () => ({ logToApp: () => {} }));

const SECOND = 'Marlowick';
const SECOND_ID = 4_200_000_002;
const SECOND_ROUTES = {
  player: `GET /users/${SECOND}/osu`,
  best: `GET /users/${SECOND_ID}/scores/best`,
};
const HD: BoardQuery = {
  ...DEFAULT_BOARD_QUERY,
  mods: { ...DEFAULT_BOARD_QUERY.mods, mode: 'custom', combos: ['HD'], hd: false },
};
const MONTH = 31 * 24 * 3600_000;

let root: string;
let app: ClientSetup;
const toast = vi.fn();
let country: string;

beforeEach(async () => {
  root = await makeTempRoot();
  app = setupClient(root);
  country = 'JP';
  vi.spyOn(Date, 'now').mockImplementation(app.clock.now);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  serve(app);
  app.website.on(SECOND_ROUTES.player, () => ({
    json: { ...fixture('user'), id: SECOND_ID, username: SECOND, country_code: country },
  }));
  app.website.on(SECOND_ROUTES.best, () => ({ json: fixture('user-best') }));
  toast.mockReset();
  const { invoke } = bridgeTo(app);
  vi.stubGlobal('window', { ord: { invoke, on: () => () => {} } as unknown as OrdBridge });
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await removeTempRoot(root);
});

/** Both plays with a player's panel. */
function video(): EditTimeline {
  const timeline = newVideo(facts({}), facts({}));
  const [track] = timeline.video;
  const name = elementClipsOf(timeline).find((clip) => clip.type === 'text')!;
  const panel = { ...name, type: 'playerInfo' as const, styleId: 'builtin:clean', options: {} };
  timeline.video.push({
    ...track!,
    id: 'panels',
    group: null,
    transitions: [],
    clips: [
      { ...panel, id: 'panel-1' },
      { ...panel, id: 'panel-2', play: 2, start: panel.start + 1 },
    ] as never,
  });
  return timeline;
}

const studio = (website?: KeptWebsite, timeline = video()) =>
  openStudio(toast, website, {}, { playerName: SECOND, timeline });

async function kept(timeline?: EditTimeline): Promise<Studio> {
  const opened = await studio(undefined, timeline);
  opened.keeper.setKeep(true);
  await idle(opened);
  return opened;
}

const requests = () => app.website.apiRequests().length;
const secondOf = (opened: Studio) => opened.others[0]!.feed;

describe('Keep as it is, of two plays', () => {
  it('keeps both players and the shared boards once, readable when stored', async () => {
    const { state } = await kept();
    const website = state.committed.website!;
    expect(website.player!.value!.username).not.toBe(SECOND);
    expect(website.others).toMatchObject([
      { play: 2, player: { value: { userId: SECOND_ID, username: SECOND, countryCode: 'JP' } } },
    ]);
    expect(website.boards).toHaveLength(1);
    expect(website.avatars.map(({ userId }) => userId)).toContain(SECOND_ID);
    const stored: unknown = JSON.parse(JSON.stringify(website));
    expect(readKeptWebsite(stored)).toEqual(website);
    expect(state.undo()).toBe('Keep website data');
    expect(state.committed.website).toBeUndefined();
  });

  it('keeps the best scores of the player whose clips show them, the second alone too', async () => {
    const opened = await studio();
    const { videoNeeds } = opened.status;
    vi.spyOn(opened.status, 'videoNeeds').mockImplementation((timeline, play) => ({
      ...videoNeeds.call(opened.status, timeline, play),
      topPlays: play === 2,
    }));
    opened.keeper.setKeep(true);
    await idle(opened);
    const website = opened.state.committed.website!;
    expect(website.others![0]!.topPlays!.value).not.toHaveLength(0);
    expect(website).not.toHaveProperty('topPlays');
  });

  it('shows both plays from what is kept, asking nothing of the website', async () => {
    const first = await kept();
    const website = structuredClone(first.state.committed.website!);
    country = 'KR';
    app.clock.time += MONTH;
    await app.cache.clear();
    const before = requests();
    const again = await studio(website);
    expect(requests()).toBe(before);
    expect(secondOf(again).sources!.player).toEqual(secondOf(first).sources!.player);
    expect(again.feed.sources!.player!.userId).not.toBe(SECOND_ID);
    expect(again.keeper.dataOf).toBe(first.keeper.dataOf);
  });

  it('adds what the second play alone asks for later, as no step', async () => {
    const opened = await kept();
    const { state } = opened;
    const { step } = state;
    await secondOf(opened).ensure(clipBoards([HD]));
    await until(() => state.committed.website!.boards.length === 2);
    expect(state.step).toBe(step);
  });

  it('switched off, both plays follow the website again', async () => {
    const opened = await kept();
    country = 'KR';
    app.clock.time += MONTH;
    opened.keeper.setKeep(false);
    await until(() => secondOf(opened).sources?.player?.countryCode === 'KR');
    expect(opened.state.committed.website).toBeUndefined();
  });

  it('updates both players in one step', async () => {
    const opened = await kept();
    const { state, keeper } = opened;
    country = 'KR';
    keeper.update();
    await idle(opened);
    expect(toast).toHaveBeenCalledExactlyOnceWith('Website data updated.', 'success');
    const now = state.committed.website!;
    expect(now.others![0]!.player!.value!.countryCode).toBe('KR');
    expect(now.boards).toHaveLength(1);
    await until(() => secondOf(opened).sources?.player?.countryCode === 'KR');
    expect(state.undo()).toBe('Update website data');
    expect(state.committed.website!.others![0]!.player!.value!.countryCode).toBe('JP');
  });

  it('updates nothing when the second player is not answered', async () => {
    const opened = await kept();
    const old = opened.state.committed.website;
    app.website.on(SECOND_ROUTES.player, { status: 500 });
    opened.keeper.update();
    await idle(opened);
    expect(opened.state.committed.website).toBe(old);
    expect(toast).toHaveBeenCalledExactlyOnceWith(
      'The website data was not updated: The osu! website did not answer.',
      'warning',
    );
  });
});

describe('data kept while the opponent changes', () => {
  const THIRD = 'Nerisse';
  const THIRD_ID = 4_200_000_003;
  const other = { kind: 'replay', hash: 'd'.repeat(32) } as const;

  beforeEach(() => {
    app.website.on(`GET /users/${THIRD}/osu`, () => ({
      json: { ...fixture('user'), id: THIRD_ID, username: THIRD },
    }));
    app.website.on(`GET /users/${THIRD_ID}/scores/best`, () => ({ json: fixture('user-best') }));
  });

  const plainVideo = () => newVideo(facts({}), facts({}));

  /** Puts another replay in the place of the second, as the studio does. */
  function changeOpponent({ state }: Pick<Studio, 'state'>): void {
    const { website } = state.committed;
    const done = state.edit(
      {
        op: 'setOpponent',
        replay: other,
        facts: facts({}),
        names: { was: ['a', 'b'], now: ['a', 'c'] },
        rules: DEFAULT_TIMELINE_RULES,
      },
      website === undefined ? {} : { website: withoutOthers(website) },
    );
    expect(done.ok).toBe(true);
  }

  /** A studio that keeps the data of both, with another replay put in the place of the second. */
  async function changed(): Promise<Studio> {
    const opened = await kept(plainVideo());
    changeOpponent(opened);
    return opened;
  }

  /** The studio as the playback opens it again after the change. */
  function reopened({ state, keeper, status }: Studio): Promise<Studio> {
    keeper.dispose();
    status.dispose();
    return studioOn(state, toast, {}, THIRD);
  }

  const second = ({ state }: Studio) => state.committed.website?.others?.[0]?.player?.value;
  const faces = ({ state }: Studio) => state.committed.website!.avatars.map(({ userId }) => userId);

  /** Runs `during` while `work` copies its first pictures (or makes its first `held` call), then lets it end. */
  async function whileCopying(
    opened: Studio,
    work: () => void,
    during: () => unknown,
    held = 'projects.keepPictures',
  ) {
    const { ord } = window;
    let release = (): void => {};
    let copying = false;
    const invoke = async (channel: string, request: never) => {
      if (channel === held && !copying) {
        copying = true;
        await new Promise<void>((resolve) => (release = resolve));
      }
      return (ord!.invoke as (channel: string, request: never) => Promise<unknown>)(
        channel,
        request,
      );
    };
    vi.stubGlobal('window', { ord: { ...ord, invoke } as unknown as OrdBridge });
    work();
    await until(() => copying);
    await during();
    release();
    await idle(opened);
  }

  it('takes nothing of the one before until the new replay has loaded', async () => {
    const opened = await changed();
    await quietFor(50);
    expect(opened.state.committed.website!.others).toBeUndefined();
  });

  it('is of the player whose replay each step has', async () => {
    const opened = await reopened(await changed());
    const { state } = opened;
    const { videoNeeds } = opened.status;
    vi.spyOn(opened.status, 'videoNeeds').mockImplementation((timeline, play) => ({
      ...videoNeeds.call(opened.status, timeline, play),
      topPlays: play === 2,
    }));
    await secondOf(opened).topPlays();
    await until(() => state.committed.website!.others?.[0]?.topPlays !== undefined);
    expect(second(opened)!.username).toBe(THIRD);
    await until(() => faces(opened).includes(THIRD_ID));
    state.undo();
    expect(second(opened)!.username).toBe(SECOND);
    expect(state.committed.website!.others![0]).not.toHaveProperty('topPlays');
    expect(faces(opened)).not.toContain(THIRD_ID);
  });

  it('is kept of the first play alone when the opponent changes meanwhile', async () => {
    const opened = await studio(undefined, plainVideo());
    const { state, keeper } = opened;
    await whileCopying(
      opened,
      () => keeper.setKeep(true),
      () => changeOpponent(opened),
    );
    expect(state.committed.website!.player!.value).not.toBeNull();
    expect(state.committed.website).not.toHaveProperty('others');
    expect(faces(opened)).not.toContain(SECOND_ID);
    expect(faces(opened)).toContain(state.committed.website!.player!.value!.userId);
    expect(toast).not.toHaveBeenCalled();
    const again = await reopened(opened);
    await until(() => second(again)?.username === THIRD);
  });

  it('is kept of the first play alone when a change of the opponent is undone meanwhile', async () => {
    const before = await studio(undefined, plainVideo());
    changeOpponent(before);
    const opened = await reopened(before);
    await whileCopying(
      opened,
      () => opened.keeper.setKeep(true),
      () => opened.state.undo(),
    );
    expect(opened.state.committed.website!.player!.value).not.toBeNull();
    expect(second(opened)).toBeUndefined();
  });

  it.each(['with', 'without'])(
    'is updated of the first play when the opponent changes, %s data of the second',
    async (kind) => {
      const opened = await kept(plainVideo());
      const { state, keeper } = opened;
      if (kind === 'without')
        state.commit({ website: withoutOthers(state.committed.website!) }, 'Made up');
      const had = state.committed.website!.player!;
      app.clock.time += 1000;
      await whileCopying(
        opened,
        () => keeper.update(),
        () => changeOpponent(opened),
      );
      expect(state.committed.website!.player!.fetchedAt).toBeGreaterThan(had.fetchedAt);
      expect(state.committed.website).not.toHaveProperty('others');
      expect(faces(opened)).not.toContain(SECOND_ID);
      expect(toast).toHaveBeenCalledExactlyOnceWith('Website data updated.', 'success');
    },
  );

  it('is updated of the first play when the studio opens again for a new opponent while it asks', async () => {
    const opened = await kept(plainVideo());
    const had = opened.state.committed.website!.player!;
    app.clock.time += 1000;
    let again: Studio | undefined;
    await whileCopying(
      opened,
      () => opened.keeper.update(),
      async () => {
        changeOpponent(opened);
        again = await reopened(opened);
      },
      'osuApi.user',
    );
    await until(() => toast.mock.calls.length > 0);
    expect(toast).toHaveBeenCalledExactlyOnceWith('Website data updated.', 'success');
    expect(again!.state.committed.website!.player!.fetchedAt).toBeGreaterThan(had.fetchedAt);
    expect(faces(again!)).not.toContain(SECOND_ID);
    await until(() => second(again!)?.username === THIRD);
  });

  it('leaves the data of the opponent an undo brings back during an update', async () => {
    const opened = await reopened(await changed());
    const { state, keeper } = opened;
    await until(() => second(opened)?.username === THIRD);
    const had = state.committed.website!.player!;
    app.clock.time += 1000;
    await whileCopying(
      opened,
      () => keeper.update(),
      () => state.undo(),
    );
    expect(state.committed.website!.player!.fetchedAt).toBeGreaterThan(had.fetchedAt);
    expect(second(opened)!.username).toBe(SECOND);
    expect(faces(opened)).toContain(SECOND_ID);
    expect(faces(opened)).not.toContain(THIRD_ID);
    expect(toast).toHaveBeenCalledExactlyOnceWith('Website data updated.', 'success');
  });
});

describe('what a video of two plays lacks of the website', () => {
  it('is told of the second player alone, on their clips and on the video', async () => {
    app.website.on(SECOND_ROUTES.player, { status: 500 });
    const { state, status } = await studio();
    const player = { player: true, topPlays: false, beatmap: false, boards: [] };
    expect(status.hint([{ section: 'player', needs: player }])).toBeNull();
    const hint = status.hint([{ section: 'player', play: 2, needs: player }]);
    expect(hint).toMatchObject({ action: 'retry' });
    const both = [
      { section: 'player', needs: player },
      { section: 'player', play: 2, needs: player },
    ] as const;
    expect(status.hint(both)).toEqual(hint);
    expect(status.badge(state.timeline)?.kind).toBe('missing');
    expect(status.hint(status.videoSections(state.timeline))?.action).toBe('retry');
    const drawing = (play: 1 | 2) => ({ ...state.timeline, ...clipsOfPlay(state.timeline, play) });
    expect(status.badge(drawing(1))).toBeNull();
    expect(status.badge(drawing(2))?.kind).toBe('missing');
  });

  it('is nothing while both plays have their answers', async () => {
    const { state, status } = await studio();
    expect(status.badge(state.timeline)).toBeNull();
    expect(status.hint(status.videoSections(state.timeline))).toBeNull();
  });
});

describe('kept data of two plays put together', () => {
  const EMPTY: KeptWebsite = { boards: [], avatars: [], pictures: [] };

  async function both(): Promise<{ whole: KeptWebsite; first: KeptWebsite }> {
    const whole = (await kept()).state.committed.website!;
    const { others: _, ...first } = whole;
    return { whole, first };
  }

  it('grows by the second player, and by nothing it has', async () => {
    const { whole, first } = await both();
    const grown = mergeKept(first, whole);
    expect(grown).toEqual(whole);
    expect(mergeKept(whole, whole)).toBe(whole);
    expect(mergeKept(EMPTY, first)).not.toHaveProperty('others');
    expect(newSince(first, whole).others).toEqual(whole.others);
    expect(newSince(whole, whole)).not.toHaveProperty('others');
    expect(isGrownFrom(first, grown)).toBe(true);
    expect(isGrownFrom(grown, first)).toBe(false);
    const other = { ...whole.others![0]!, player: { value: null, fetchedAt: 1 } };
    expect(isGrownFrom(whole, { ...whole, others: [other] })).toBe(false);
  });

  it('adds the best scores of a second player it has', async () => {
    const { whole } = await both();
    const best = { value: [], fetchedAt: 7 };
    const more = mergeKept(whole, { ...EMPTY, others: [{ play: 2, topPlays: best }] });
    expect(more.others).toEqual([{ ...whole.others![0]!, topPlays: best }]);
  });

  it('gives a project with another second play no picture that only the one before has', async () => {
    const { whole } = await both();
    const coverOf = (name: string) => ({
      url: `https://assets.example/${name}.jpg`,
      sha256: 'f'.repeat(64),
    });
    const [ofFirst, ofSecond] = [coverOf('first'), coverOf('second')];
    const covered = (player: KeptWebsite['player'], { url }: { url: string }) => ({
      player: { ...player!, value: { ...player!.value!, coverUrl: url } },
    });
    const website: KeptWebsite = {
      ...whole,
      ...covered(whole.player, ofFirst),
      others: [{ play: 2, ...covered(whole.others![0]!.player, ofSecond) }],
      pictures: [ofFirst, ofSecond],
    };
    const { others: _, ...first } = website;
    const alone = {
      ...first,
      avatars: website.avatars.filter(({ userId }) => userId !== SECOND_ID),
      pictures: [ofFirst],
    };
    const told = { website, second: 'one' };
    const project = { timeline: newVideo(facts({}), facts({})) };
    expect(toAdd(told, project)).toEqual(alone);
    expect(toKeep(told, project)).toEqual(alone);
    expect(toKeep({ ...told, website: alone }, { ...project, website })).toEqual({
      ...website,
      avatars: expect.arrayContaining(website.avatars) as unknown,
      pictures: expect.arrayContaining(website.pictures) as unknown,
    });
    expect(toKeep({ website, second: undefined }, { timeline: {} })).toBe(website);
  });

  it('names the pictures of both players, and gives each play its own', async () => {
    const { whole } = await both();
    const urls = unkeptUrls({ ...whole, avatars: [], pictures: [] });
    expect(urls).toContain(whole.others![0]!.player!.value!.avatarUrl);
    expect(keptPlayerOf(whole, 1)!.user.userId).toBe(whole.player!.value!.userId);
    expect(keptPlayerOf(whole, 2)!.user.userId).toBe(SECOND_ID);
  });
});
