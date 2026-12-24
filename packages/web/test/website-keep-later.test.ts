/**
 * What is added to the kept website data after `Keep`, on the application with the server
 * package's made-up website: the boards and pictures the play had since, in the steps that keep.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BOARD_QUERY } from '@ord/core';
import type { BoardQuery, OrdBridge, PictureAnswer } from '@ord/core';
import {
  bridgeTo,
  makeTempRoot,
  removeTempRoot,
  setupClient,
} from '../../../test-support/website-application.ts';
import type { ClientSetup } from '../../../test-support/website-application.ts';
import { quietFor, until } from '../../../test-support/timing.ts';
import { boardNeeds } from '../src/project/website-needs.ts';
import { clipBoards } from './clip-boards.ts';
import { serve } from './website-play.ts';
import { idle, openStudio } from './website-studio.ts';

vi.mock('../src/page-log.ts', () => ({ logToApp: () => {} }));

const DAY = 24 * 3600_000;
const PICTURE = 'e'.repeat(64);

const filtered = (...combos: string[]): BoardQuery => ({
  ...DEFAULT_BOARD_QUERY,
  mods: { ...DEFAULT_BOARD_QUERY.mods, mode: 'custom', combos, hd: false },
});
const HD = filtered('HD');
/** As the app names the boards in use: by a function, asked again when the data changes. */
const inUse = (query: BoardQuery) => () => clipBoards([query]);

let root: string;
let app: ClientSetup;
/** What the picture host gives, to the play and to a copy. */
let pictures: (url: string) => PictureAnswer;
/** What a copy of pictures into the library answers instead; null: as the host gives. */
let copy: ((urls: string[], give: () => Promise<unknown>) => Promise<unknown>) | null;
/** An answer of the website as the page gets it, changed. */
let spoil: (channel: string, value: never) => void;
/** The addresses asked for, by the play and for copies. */
let drawn: string[];
let copied: string[][];
const toast = vi.fn();

beforeEach(async () => {
  root = await makeTempRoot();
  app = setupClient(root);
  vi.spyOn(Date, 'now').mockImplementation(app.clock.now);
  serve(app);
  pictures = () => PICTURE;
  copy = null;
  spoil = () => {};
  drawn = [];
  copied = [];
  toast.mockReset();
  const bridge = bridgeTo(app, (url) => pictures(url));
  const give = bridge.invoke as unknown as (channel: string, request: never) => Promise<unknown>;
  const invoke = async (channel: string, request: never) => {
    const { urls } = request as { urls: string[] };
    if (channel === 'osuApi.pictures') drawn.push(...urls);
    if (channel === 'projects.keepPictures') {
      copied.push(urls);
      if (copy !== null) return copy(urls, () => give(channel, request));
    }
    const answer = (await give(channel, request)) as { value?: { value?: unknown } };
    if (answer.value?.value != null) spoil(channel, answer.value.value as never);
    return answer;
  };
  vi.stubGlobal('window', { ord: { invoke, on: () => () => {} } as unknown as OrdBridge });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await removeTempRoot(root);
});

const requests = () => app.website.apiRequests().length;

async function kept() {
  const opened = await openStudio(toast);
  opened.keeper.setKeep(true);
  await idle(opened);
  return opened;
}

const modsKept = ({ state }: Awaited<ReturnType<typeof kept>>) =>
  state.committed.website!.boards.map((board) => board.mods.join(''));

describe('a board asked for after Keep', () => {
  it('is not kept from an expired answer, which is shown with its line until Retry has it anew', async () => {
    const before = await openStudio(toast);
    await before.feed.ensure(inUse(HD));
    app.clock.time += 40 * DAY;
    const opened = await kept();
    const { state, feed, status } = opened;
    const hint = () => status.hint([{ section: 'board', needs: boardNeeds([HD]) }])?.tip ?? '';
    app.website.offline = new TypeError('fetch failed');
    await feed.ensure(inUse(HD));
    await until(() => hint().includes('Showing its data of'));
    expect(modsKept(opened)).toEqual(['']);

    app.website.offline = null;
    const sent = requests();
    status.retry();
    await until(() => state.committed.website!.boards.length === 2);
    expect(requests()).toBe(sent + 1);
    expect(state.committed.website!.boards[1]!.fetchedAt).toBe(app.clock.time);
    await until(() => status.hint([{ section: 'board', needs: boardNeeds([HD]) }]) === null);
  });
});

describe('what is added to the steps of the history', () => {
  const DT = filtered('DT');

  it('is what is new since: the step of Update gets no board back that Update dropped', async () => {
    const opened = await kept();
    const { state, feed, keeper } = opened;
    await feed.ensure(inUse(HD));
    await until(() => modsKept(opened).includes('HD'));
    keeper.update();
    await idle(opened);
    expect(modsKept(opened)).toEqual(['HD']);
    state.undo();
    expect(modsKept(opened)).toEqual(['', 'HD']);
    await feed.ensure(inUse(DT));
    await until(() => modsKept(opened).includes('DT'));
    state.redo();
    expect(modsKept(opened)).toContain('DT');
    expect(modsKept(opened)).not.toContain('');
  });

  it('leaves the data of an Update made while the pictures were copied as it is', async () => {
    pictures = () => null;
    const opened = await kept();
    const { feed, keeper } = opened;
    let release = (): void => {};
    let held: Promise<unknown> | null = null;
    copy = (_urls, give) => {
      if (held !== null) return give();
      held = new Promise<void>((resolve) => (release = resolve)).then(give);
      return held;
    };
    await feed.ensure(inUse(HD));
    await until(() => held !== null);
    keeper.update();
    await idle(opened);
    release();
    await quietFor(100);
    expect(modsKept(opened)).toEqual(['HD']);
  });

  it('leaves out a board of the data before an Update made while its pictures were copied', async () => {
    pictures = () => null;
    const opened = await kept();
    const { feed, keeper } = opened;
    let release = (): void => {};
    let held: Promise<unknown> | null = null;
    copy = (_urls, give) => {
      if (held !== null) return give();
      held = new Promise<void>((resolve) => (release = resolve)).then(give);
      return held;
    };
    await feed.ensure(inUse(HD));
    await until(() => held !== null);
    await feed.ensure(inUse(DT));
    keeper.update();
    await idle(opened);
    // The query of DT asks for NC too.
    expect(modsKept(opened)).toEqual(['DT', 'NC']);
    release();
    await quietFor(100);
    expect(modsKept(opened)).toEqual(['DT', 'NC']);
  });

  it('takes the pictures of its players to the steps that lack them', async () => {
    const opened = await kept();
    const { state, feed } = opened;
    const full = state.committed.website!;
    // The faces of players who are on the board asked for next, too.
    expect(full.avatars.length).toBeGreaterThan(0);
    state.commit({ website: { boards: [], avatars: [], pictures: [] } }, 'Without them');
    state.undo();
    await feed.ensure(inUse(HD));
    await until(() => modsKept(opened).includes('HD'));
    state.redo();
    expect(modsKept(opened)).toEqual(['HD']);
    expect(state.committed.website!.avatars).toEqual(full.avatars);
  });

  it('goes into every step that keeps data, not into the open one alone', async () => {
    const opened = await kept();
    const { state, feed } = opened;
    state.commit({ layoutPresetId: 'another' }, 'Import');
    state.undo();
    await feed.ensure(inUse(HD));
    await until(() => modsKept(opened).includes('HD'));
    state.redo();
    expect(modsKept(opened)).toContain('HD');
  });
});

describe('a picture the play had only after Keep', () => {
  let had: boolean;
  beforeEach(() => {
    had = false;
    pictures = () => (had ? PICTURE : null);
  });

  it('is copied into what is kept, with no step and no request of its own', async () => {
    const opened = await kept();
    const { state, feed } = opened;
    const website = () => state.committed.website!;
    expect(website().avatars).toEqual([]);
    had = true;
    const sent = requests();
    drawn = [];
    copied = [];
    await feed.loadPictures();
    await until(() => website().avatars.length > 0);
    expect(website().avatars.every((avatar) => avatar.sha256 === PICTURE)).toBe(true);
    // The player's cover and badges, which the play has not had, are not asked for.
    expect(website().pictures).toEqual([]);
    expect(copied.flat().filter((url) => !drawn.includes(url))).toEqual([]);
    expect(requests()).toBe(sent);
    state.undo();
    expect(state.committed.website).toBeUndefined();
  });

  it('is not asked for again when it cannot be copied', async () => {
    const opened = await kept();
    copy = async (urls) => ({ ok: true, value: urls.map(() => null) });
    had = true;
    copied = [];
    await opened.feed.loadPictures();
    await until(() => copied.length > 0);
    await opened.feed.loadPictures();
    opened.status.retry();
    await quietFor(200);
    expect(copied).toHaveLength(1);
  });
});

describe('data that could not be read back', () => {
  const tooMuch = (channel: string) => (name: string, value: { pp: number }) => {
    if (name === channel) value.pp = -1;
  };

  it('is not kept, and the user is told', async () => {
    spoil = tooMuch('osuApi.user');
    const opened = await openStudio(toast);
    opened.keeper.setKeep(true);
    await idle(opened);
    expect(opened.state.committed.website).toBeUndefined();
    expect(toast).toHaveBeenCalledWith('The website data could not be kept.', 'warning');
  });

  it('leaves what is kept as it was at Update', async () => {
    const opened = await kept();
    const before = opened.state.committed.website;
    spoil = tooMuch('osuApi.user');
    opened.keeper.update();
    await idle(opened);
    expect(opened.state.committed.website).toBe(before);
    expect(toast).toHaveBeenCalledWith(
      'The website data was not updated: The osu! website gave an unexpected answer.',
      'warning',
    );
  });

  it('is not added to what is kept', async () => {
    const opened = await kept();
    spoil = (channel, value: { scores: { pp: number }[] }) => {
      if (channel === 'osuApi.leaderboard') value.scores[0]!.pp = -1;
    };
    await opened.feed.ensure(inUse(HD));
    await quietFor(200);
    expect(modsKept(opened)).toEqual(['']);
    expect(console.warn).toHaveBeenCalledWith(
      'What the website told since cannot be read back and is not kept.',
    );
  });
});
