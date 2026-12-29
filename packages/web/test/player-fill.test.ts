/** Filling a player looked up before into clips or the thumbnail: what is copied, what is written, and when nothing is. */
import type { AssetInfo, KeptWebsite, OsuPlayerCopy, OsuUser } from '@ord/core';
import { builtinSceneLooks } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StudioState } from '../src/project/studio-state.ts';
import { loadProject, newState, withElement } from './project-fixtures.ts';

const call = vi.hoisted(() => vi.fn());
const rememberAsset = vi.hoisted(() => vi.fn());
vi.mock('../src/ipc.ts', () => ({ call, onEvent: vi.fn(), IpcCallError: class extends Error {} }));
vi.mock('../src/assets/asset-catalogue.ts', async (original) => ({
  ...(await original<typeof import('../src/assets/asset-catalogue.ts')>()),
  rememberAsset,
}));

const { fillPlayerIn } = await import('../src/project/player-fill.ts');

const picture = (letter: string): AssetInfo => ({
  sha256: letter.repeat(64),
  type: 'png',
  name: `${letter}.png`,
  bytes: 10,
  lastUsedMs: 0,
  durationMs: null,
});

const USER: OsuUser = {
  userId: 7,
  username: 'Invented Player',
  countryCode: 'NO',
  avatarUrl: null,
  globalRank: 1234,
  countryRank: 56,
  pp: 4321,
  accuracy: 0.98,
  playCount: 100,
  playTimeSeconds: 7200,
  level: 50,
  badges: 0,
  badgeList: [],
  coverUrl: null,
  countryName: 'Norway',
  monthlyPlayCounts: [],
  fetchedAt: 1,
};

const COPY: OsuPlayerCopy = {
  user: USER,
  avatar: picture('a'),
  cover: null,
  badges: [],
  unread: [],
};

let copy: OsuPlayerCopy;
const toast = vi.fn();

beforeEach(() => {
  call.mockReset();
  toast.mockReset();
  rememberAsset.mockReset();
  copy = COPY;
  call.mockImplementation(async () => copy);
});

/** A project with two player tags, a and b. */
function studio(): { state: StudioState; a: string; b: string } {
  const project = loadProject('k', builtinSceneLooks());
  const first = withElement(project.timeline, 'playerInfo', null, 0);
  const second = withElement(first.timeline, 'playerInfo', null, 5000);
  const state = newState({ ...project, timeline: second.timeline });
  return { state, a: first.id, b: second.id };
}

const playerOf = (state: StudioState, id: string) =>
  elementClipsOf(state.timeline).find((clip) => clip.id === id)!.player;

const target = (...clips: string[]) => ({
  kind: 'clips' as const,
  clips,
  fields: ['name', 'avatar', 'country', 'globalRank'] as const,
});

const fill = (state: StudioState, to: Parameters<typeof fillPlayerIn>[0]['target']) =>
  fillPlayerIn({ state, play: 1, userId: 7, target: to, toast });

describe('fillPlayerIn', () => {
  it('copies only the pictures the clips show, and writes the clips named in one step', async () => {
    const { state, a, b } = studio();
    const before = state.timeline;
    await fill(state, target(a));
    expect(call).toHaveBeenCalledExactlyOnceWith('osuApi.copyPlayer', {
      userId: 7,
      pictures: ['avatar'],
    });
    expect(playerOf(state, a)).toEqual({
      name: 'Invented Player',
      avatar: {
        asset: { sha256: 'a'.repeat(64), type: 'png', name: 'a.png' },
        frame: { x: 0, y: 0, scale: 1 },
      },
      country: 'NO',
      globalRank: 1234,
    });
    expect(playerOf(state, b)).toBeUndefined();
    expect(rememberAsset).toHaveBeenCalledWith(picture('a'));
    expect(toast.mock.calls).toEqual([
      ['Filled in Invented Player. Undo takes it back in one step.'],
    ]);
    state.undo();
    expect(state.timeline).toEqual(before);
    await fill(state, target(a, b));
    expect(playerOf(state, a)!.name).toBe('Invented Player');
    expect(playerOf(state, b)!.name).toBe('Invented Player');
    state.undo();
    expect(state.timeline).toEqual(before);
  });

  it('writes a GIF picture as any other', async () => {
    const { state, a } = studio();
    copy = { ...COPY, avatar: { ...picture('a'), type: 'gif', name: 'a.gif' } };
    await fill(state, target(a));
    expect(playerOf(state, a)!.avatar!.asset).toEqual({
      sha256: 'a'.repeat(64),
      type: 'gif',
      name: 'a.gif',
    });
    expect(toast.mock.calls).toEqual([
      ['Filled in Invented Player. Undo takes it back in one step.'],
    ]);
  });

  it.each([
    [['cover'], 'Left out the cover: the picture cannot be read.'],
    [
      ['profile picture', 'badge 2'],
      'Left out the profile picture, badge 2: the pictures cannot be read.',
    ],
  ])('writes the rest when %j cannot be read, and says which', async (unread, said) => {
    const { state, a } = studio();
    copy = { ...COPY, unread };
    await fill(state, target(a));
    expect(playerOf(state, a)!.name).toBe('Invented Player');
    expect(toast.mock.calls.at(-1)).toEqual([said, 'warning']);
  });

  it('writes none for a picture the project has no room for, and says so', async () => {
    const { state, a } = studio();
    const media = Array.from({ length: 100 }, (_, index) => ({
      sha256: index.toString(16).padStart(64, '0'),
      type: 'png' as const,
      name: `${index}.png`,
    }));
    state.commit({ media }, 'fill the list');
    await fill(state, target(a));
    expect(playerOf(state, a)!.avatar!.asset).toBeNull();
    expect(playerOf(state, a)!.name).toBe('Invented Player');
    expect(toast).toHaveBeenLastCalledWith(
      'Left out 1 picture: a project takes at most 100 files.',
      'warning',
    );
  });

  it('counts the picture it replaces as free', async () => {
    const { state, a } = studio();
    const media = Array.from({ length: 99 }, (_, index) => ({
      sha256: index.toString(16).padStart(64, '0'),
      type: 'png' as const,
      name: `${index}.png`,
    }));
    state.commit({ media }, 'fill the list');
    await fill(state, target(a));
    copy = { ...COPY, avatar: picture('c') };
    await fill(state, target(a));
    expect(playerOf(state, a)!.avatar!.asset!.sha256).toBe('c'.repeat(64));
  });

  it('writes the clips chosen at the press, whatever is selected when the pictures are there', async () => {
    const { state, a, b } = studio();
    state.select({ clips: [a] });
    const filling = fill(state, target(a));
    state.select({ clips: [b] });
    await filling;
    expect(playerOf(state, a)!.name).toBe('Invented Player');
    expect(playerOf(state, b)).toBeUndefined();
  });

  it('takes no second press while the first is under way', async () => {
    const { state, a, b } = studio();
    const first = fill(state, target(a));
    await fill(state, target(b));
    await first;
    expect(call).toHaveBeenCalledTimes(1);
    expect(playerOf(state, b)).toBeUndefined();
    await fill(state, target(b));
    expect(playerOf(state, b)!.name).toBe('Invented Player');
  });

  it('writes nothing once the screen is left, or another version is open', async () => {
    const left = studio();
    const closing = fill(left.state, target(left.a));
    left.state.close();
    await closing;
    expect(playerOf(left.state, left.a)).toBeUndefined();
    expect(toast).not.toHaveBeenCalled();

    const other = studio();
    const switching = fill(other.state, target(other.a));
    other.state.reset(other.state.committed);
    await switching;
    expect(playerOf(other.state, other.a)).toBeUndefined();
    expect(toast).toHaveBeenCalledWith(
      'Invented Player was not applied: another version was opened.',
      'warning',
    );
  });

  it('writes to what is left of the clips, and nothing when an undo took them all', async () => {
    const { state, a, b } = studio();
    state.edit({ op: 'delete', clips: [b], alone: true });
    await fill(state, target(a, b));
    expect(playerOf(state, a)!.name).toBe('Invented Player');
    const gone = studio();
    const filling = fill(gone.state, target(gone.a));
    gone.state.edit({ op: 'delete', clips: [gone.a], alone: true });
    const step = gone.state.step;
    await filling;
    expect(gone.state.step).toBe(step);
  });

  it('says why when the player cannot be copied', async () => {
    const { state, a } = studio();
    call.mockRejectedValue(new Error('That player is not in the API cache any more.'));
    await fill(state, target(a));
    expect(playerOf(state, a)).toBeUndefined();
    expect(toast).toHaveBeenCalledWith(expect.any(String), 'error');
  });

  it('copies from the player the project keeps too, with the pictures it has of them', async () => {
    const { state, a } = studio();
    const face = 'https://a.ppy.sh/7?1.png';
    const cover = 'https://assets.ppy.sh/user-profile-covers/7/a.png';
    const user = { ...USER, avatarUrl: face, coverUrl: cover };
    const website: KeptWebsite = {
      player: { value: user, fetchedAt: 5 },
      boards: [],
      avatars: [{ userId: 7, sha256: 'c'.repeat(64) }],
      pictures: [],
    };
    state.commit({ website }, 'Keep website data');
    await fill(state, target(a));
    expect(call).toHaveBeenCalledWith('osuApi.copyPlayer', {
      userId: 7,
      pictures: ['avatar'],
      kept: { user, fetchedAt: 5, pictures: [{ url: face, sha256: 'c'.repeat(64) }] },
    });
  });

  it('writes the thumbnail’s name, picture and country in its own step', async () => {
    const { state, a } = studio();
    const before = state.committed.thumbnail;
    await fill(state, { kind: 'thumbnail' });
    expect(call).toHaveBeenCalledWith('osuApi.copyPlayer', { userId: 7, pictures: ['avatar'] });
    expect(state.committed.thumbnail.fields.player).toEqual({
      kind: 'manual',
      value: 'Invented Player',
    });
    expect(state.committed.thumbnail.fields.rank).toEqual(before.fields.rank);
    expect(state.committed.thumbnail.player?.country).toBe('NO');
    expect(playerOf(state, a)).toBeUndefined();
    state.undo();
    expect(state.committed.thumbnail).toEqual(before);
  });
});
