/**
 * The Player section of clips whose badges and months are their own alone, and what a fill leaves
 * of the website's data that comes after it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks, playerValues } from '@ord/core';
import type { AssetInfo, OsuUser, PlayerOverrides, SceneData } from '@ord/core';
import { cardClipsOf } from '@ord/core/edit';
import type { SceneClip } from '@ord/core/edit';
import { rememberAsset } from '../src/assets/asset-catalogue.ts';
import type { PanelContext } from '../src/studio/panel/context.ts';
import { ShownYear } from '../src/studio/panel/month-grid.ts';
import { clipPlayerRows } from '../src/studio/panel/player-data.ts';
import { sampleSceneData } from '../../../test-support/scene-data.ts';
import { FakeElement, installFakeDom } from './fake-dom.ts';
import { FACTS, loadProject, newState } from './project-fixtures.ts';

const call = vi.hoisted(() => vi.fn());
vi.mock('../src/ipc.ts', () => ({ call, onEvent: vi.fn(), IpcCallError: class extends Error {} }));
vi.mock('../src/ui/toast.ts', () => ({ showToast: vi.fn() }));

beforeEach(() => {
  installFakeDom();
  call.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

const PICTURE = 'e'.repeat(64);
const FILE = { sha256: PICTURE, type: 'png' as const, name: 'cup.png' };
const URL = 'https://assets.ppy.sh/profile-badges/one.png';
const ADDED = { id: 'a', picture: FILE, label: 'Cup' };
const MONTHS = [
  { month: '2025-11', count: 5 },
  { month: '2025-12', count: 6 },
];

/** The sample play, whose player has one badge and two months on the website. */
function website(patch: Partial<OsuUser> = {}): SceneData {
  const data = sampleSceneData({ online: true, failed: false });
  Object.assign(data.player.online!, {
    badges: 1,
    badgeList: [{ imageUrl: URL, description: 'One' }],
    monthlyPlayCounts: MONTHS,
    ...patch,
  });
  return data;
}

/** A project with two player cards, holding the values given. */
function studio(first?: PlayerOverrides, second?: PlayerOverrides) {
  const state = newState(loadProject('k', builtinSceneLooks(), null, FACTS));
  const card = cardClipsOf(state.timeline).find((clip) => clip.scene === 'playerCard')!;
  state.edit({ op: 'split', clips: [card.id], at: card.start + 1000, alone: true });
  const cards = () => cardClipsOf(state.timeline).filter((clip) => clip.scene === 'playerCard');
  const ids = cards().map((clip) => clip.id);
  cards().forEach((clip, index) => {
    const player = [first, second][index];
    if (player !== undefined) clip.player = structuredClone(player);
  });
  const player = (index: number): SceneClip['player'] => cards()[index]!.player;

  const monthYear = new ShownYear(() => undefined);
  /** Draws the Player section of the first `count` cards. */
  const draw = (count: number, data: SceneData | null = website(), files: object = {}): void => {
    const rows = clipPlayerRows(
      {
        state,
        sceneData: data,
        wantScenes: () => undefined,
        scenesLoad: () => null,
        undrawnOf: () => undefined,
        files,
        monthYear,
        websiteLine: () => null,
      } as unknown as PanelContext,
      cards().slice(0, count),
    ) as unknown as FakeElement[];
    FakeElement.body.replaceChildren(...rows);
  };
  return { state, ids, player, draw };
}

const one = (selector: string): FakeElement => FakeElement.body.querySelector(selector)!;
const month = (name: string): FakeElement => one(`[data-field="player-monthly-${name}"]`);
const tipOf = (field: string): string => one(`[data-prop="player:${field}"]`).dataset.tip!;
const badgesShown = (): string =>
  one('[data-prop="player:badges"] .player-badges__count').textContent;

function type(input: FakeElement, text: string): void {
  (input as unknown as { value: string }).value = text;
  input.dispatch('change');
}

describe('the months of a clip that shows its own alone', () => {
  it('hint at no count of the website’s', () => {
    const { draw } = studio({ ownMonthlyOnly: true, monthly: { '2025-12': 90 } });
    draw(1);
    expect(month('2025-12').getAttribute('value')).toBe('90');
    expect(month('2025-12').getAttribute('placeholder')).toBe('—');
    expect(month('2025-11').getAttribute('placeholder')).toBe('—');
    expect(tipOf('monthly')).not.toContain('Empty follows the website.');
  });

  it('hint at the website’s where the clip is not marked', () => {
    const { draw } = studio();
    draw(1);
    expect(month('2025-11').getAttribute('placeholder')).toBe('5');
    expect(tipOf('monthly')).toContain('Empty follows the website.');
  });
});

describe('the year of the months', () => {
  /** 64 months up to December 2025: the first is September 2020, and the highest. */
  const LONG = Array.from({ length: 64 }, (_, index) => {
    const month = 2020 * 12 + 8 + index;
    return {
      month: `${Math.floor(month / 12)}-${String((month % 12) + 1).padStart(2, '0')}`,
      count: index === 0 ? 900 : 10 + index,
    };
  });
  const year = (): FakeElement => one('[data-studio="player-months-year"]');
  const cells = (): string[] =>
    FakeElement.body
      .querySelectorAll('[data-studio="player-months"] input')
      .map((input) => (input as unknown as FakeElement).getAttribute('data-field')!);
  const button = (name: 'earlier' | 'later'): FakeElement & { disabled: boolean } =>
    one(`[data-studio="player-months-${name}"]`) as FakeElement & { disabled: boolean };

  it('is the newest one first, and each month of every other can be typed', () => {
    const { draw, player } = studio();
    const data = website({ monthlyPlayCounts: LONG });
    draw(1, data);
    expect(year().textContent).toBe('2025');
    expect(cells()).toEqual(
      Array.from(
        { length: 12 },
        (_, index) => `player-monthly-2025-${String(index + 1).padStart(2, '0')}`,
      ),
    );
    for (let turned = 0; turned < 5; turned++) {
      button('earlier').click();
      draw(1, data);
    }
    expect(year().textContent).toBe('2020');
    expect(month('2020-09').getAttribute('placeholder')).toBe('900');
    expect(month('2020-08').getAttribute('placeholder')).toBe('—');
    type(month('2020-09'), '40');
    expect(player(0)).toEqual({ monthly: { '2020-09': 40 } });
    draw(1, data);
    expect(year().textContent).toBe('2020');
    expect(year().classList.contains('is-edited')).toBe(true);
    button('later').click();
    draw(1, data);
    expect(year().textContent).toBe('2021');
    expect(year().classList.contains('is-edited')).toBe(false);
  });

  it('goes no earlier than 2007', () => {
    const { draw } = studio();
    const old = website({ monthlyPlayCounts: [{ month: '2008-02', count: 1 }] });
    draw(1, old);
    expect(button('earlier').disabled).toBe(false);
    button('earlier').click();
    draw(1, old);
    expect(year().textContent).toBe('2007');
    expect(button('earlier').disabled).toBe(true);
    expect(button('later').disabled).toBe(false);
  });

  it('names each way to turn, and leaves the focus on a button that works in the last year', () => {
    const { draw } = studio();
    const old = website({ monthlyPlayCounts: [{ month: '2009-02', count: 1 }] });
    draw(1, old);
    expect(button('earlier').dataset.tip).toBe('Earlier year');
    expect(button('later').dataset.tip).toBe('Later year');
    button('earlier').focus();
    button('earlier').click();
    expect(document.activeElement).toBe(button('earlier'));
    draw(1, old);
    button('earlier').focus();
    button('earlier').click();
    expect(document.activeElement).toBe(button('later'));
  });

  it('stays when the only month typed in it is taken away again', () => {
    const { draw, player } = studio({ monthly: { '2025-03': 7 } });
    const data = website({ monthlyPlayCounts: [{ month: '2024-02', count: 1 }] });
    draw(1, data);
    expect(year().textContent).toBe('2025');
    type(month('2025-03'), '');
    expect(player(0)).toBeUndefined();
    draw(1, data);
    expect(year().textContent).toBe('2025');
  });

  it('stays where a month is typed for a player with none, and starts on that of the play', () => {
    const { draw, player } = studio();
    const none = website({ monthlyPlayCounts: [] });
    none.player.playedAt = new Date(2023, 4, 5, 12).getTime();
    draw(1, none);
    expect(year().textContent).toBe('2023');
    type(month('2023-05'), '7');
    draw(1, none);
    button('earlier').click();
    draw(1, none);
    type(month('2022-11'), '3');
    draw(1, none);
    expect(year().textContent).toBe('2022');
    expect(player(0)).toEqual({ monthly: { '2022-11': 3, '2023-05': 7 } });
  });

  it('shows every month typed before, and is no step of the history nor a change of the project', () => {
    const typed = { '2021-03': 8, '2024-12': 9, '2025-12': 1 };
    const { state, draw } = studio({ monthly: typed });
    const before = JSON.stringify(state.project);
    const label = state.undoLabel;
    const step = state.step;
    const found: Record<string, number> = {};
    draw(1);
    for (let turned = 0; turned < 6; turned++) {
      for (const name of Object.keys(typed)) {
        const cell = FakeElement.body.querySelector(`[data-field="player-monthly-${name}"]`);
        if (cell !== null) found[name] = Number(cell.getAttribute('value'));
      }
      button('earlier').click();
      draw(1);
    }
    expect(found).toEqual(typed);
    expect(JSON.stringify(state.project)).toBe(before);
    expect(state.undoLabel).toBe(label);
    expect(state.step).toBe(step);
  });

  it('gives back every year with one reset, which one undo takes back', () => {
    const { state, draw, player } = studio();
    draw(1);
    type(month('2025-12'), '90');
    button('earlier').click();
    draw(1);
    type(month('2024-01'), '80');
    const typed = { monthly: { '2024-01': 80, '2025-12': 90 } };
    expect(player(0)).toEqual(typed);
    draw(1);
    one('[data-studio="player-reset-monthly"]').click();
    expect(player(0)).toBeUndefined();
    state.undo();
    expect(player(0)).toEqual(typed);
  });

  it('changes the months of one card and leaves the other', () => {
    const own = { monthly: { '2025-11': 33 } };
    const { draw, player } = studio(undefined, own);
    draw(1);
    type(month('2025-12'), '90');
    expect(player(0)).toEqual({ monthly: { '2025-12': 90 } });
    expect(player(1)).toEqual(own);
  });
});

describe('the reset of a mark', () => {
  it('is offered by the row and the section though nothing is typed beside it', () => {
    const { draw, player } = studio({ ownBadgesOnly: true, ownMonthlyOnly: true });
    draw(1);
    expect(badgesShown()).toBe('None');
    expect(one('[data-studio="player-reset-badges"]').style.visibility).toBe('visible');
    expect(one('[data-studio="player-reset-monthly"]').style.visibility).toBe('visible');
    one('[data-studio="player-reset-badges"]').click();
    expect(player(0)).toEqual({ ownMonthlyOnly: true });
    draw(1);
    expect(badgesShown()).toBe('1 badge');
    one('[data-studio="player-reset"]').click();
    expect(player(0)).toBeUndefined();
  });
});

describe('editing marked lists', () => {
  it('leaves no badge, not the website’s, once the last one is removed', () => {
    const { draw, player } = studio({
      ownBadgesOnly: true,
      badges: { removed: [], added: [ADDED] },
    });
    draw(1);
    one('[data-studio="player-badge-remove"]').click();
    expect(player(0)).toEqual({ ownBadgesOnly: true });
    draw(1);
    expect(badgesShown()).toBe('None');
  });

  it('removes a badge from each clip’s own list, when one is marked and one is not', () => {
    const { draw, player } = studio(
      { ownBadgesOnly: true, badges: { removed: [], added: [ADDED] } },
      { badges: { removed: [URL], added: [ADDED] } },
    );
    draw(2);
    expect(badgesShown()).toBe('1 badge');
    one('[data-studio="player-badge-remove"]').click();
    expect(player(0)).toEqual({ ownBadgesOnly: true });
    expect(player(1)).toEqual({ badges: { removed: [URL], added: [] } });
  });

  it('writes a month to each clip’s own counts', () => {
    const { draw, player } = studio({
      ownMonthlyOnly: true,
      monthly: { '2025-11': 5, '2025-12': 6 },
    });
    draw(2);
    expect(month('2025-12').getAttribute('value')).toBe('6');
    type(month('2025-12'), '7');
    expect(player(0)).toEqual({
      ownMonthlyOnly: true,
      monthly: { '2025-11': 5, '2025-12': 7 },
    });
    expect(player(1)).toEqual({ monthly: { '2025-12': 7 } });
  });

  it('adds a badge to each clip and keeps each mark', async () => {
    const info: AssetInfo = { ...FILE, bytes: 1, lastUsedMs: 0, durationMs: null };
    rememberAsset(info);
    const { draw, player } = studio(
      { ownBadgesOnly: true },
      { badges: { removed: [URL], added: [] } },
    );
    draw(2, website(), { pick: async () => PICTURE });
    one('[data-studio="player-badge-add"]').click();
    await vi.waitFor(() => expect(player(1)!.badges!.added).toHaveLength(1));
    expect(player(0)!.ownBadgesOnly).toBe(true);
    expect(player(0)!.badges!.added).toHaveLength(1);
    expect(player(1)).not.toHaveProperty('ownBadgesOnly');
    expect(player(1)!.badges!.removed).toEqual([URL]);
  });

  it('is Mixed when the marked clip and the other show different badges', () => {
    const { draw } = studio({ ownBadgesOnly: true });
    draw(2);
    expect(badgesShown()).toBe('Mixed');
  });

  it('is Mixed when the same pictures stand for another number of badges', () => {
    const counted = (unlisted: number): PlayerOverrides => ({
      ownBadgesOnly: true,
      badges: { removed: [], added: [], unlisted },
    });
    const { draw } = studio(counted(20), counted(5));
    draw(2);
    expect(badgesShown()).toBe('Mixed');
  });

  it('says how many the card writes, also when no picture stands for them', () => {
    const { draw } = studio(
      { ownBadgesOnly: true, badges: { removed: [], added: [], unlisted: 20 } },
      { ownBadgesOnly: true, badges: { removed: [], added: [ADDED], unlisted: 1 } },
    );
    draw(1);
    expect(badgesShown()).toBe('20 badges');
    expect(FakeElement.body.querySelector('[data-studio="player-badge-remove"]')).toBeNull();
  });

  it('keeps the badges only counted while one is left to take away, and no longer', () => {
    const other = { ...ADDED, id: 'b' };
    const { draw, player } = studio({
      ownBadgesOnly: true,
      badges: { removed: [], added: [ADDED, other], unlisted: 12 },
    });
    draw(1);
    one('[data-studio="player-badge-remove"]').click();
    expect(player(0)!.badges).toEqual({ removed: [], added: [other], unlisted: 12 });
    draw(1);
    one('[data-studio="player-badge-remove"]').click();
    expect(player(0)).toEqual({ ownBadgesOnly: true });
  });

  it('keeps the badges only counted when one is added', async () => {
    rememberAsset({ ...FILE, bytes: 1, lastUsedMs: 0, durationMs: null });
    const { draw, player } = studio({
      ownBadgesOnly: true,
      badges: { removed: [], added: [], unlisted: 20 },
    });
    draw(1, website(), { pick: async () => PICTURE });
    one('[data-studio="player-badge-add"]').click();
    await vi.waitFor(() => expect(player(0)!.badges!.added).toHaveLength(1));
    expect(player(0)!.badges!.unlisted).toBe(20);
  });
});

describe('website data that comes after the list was opened', () => {
  it('shows nothing of the replay’s player on the filled clip, then or later', async () => {
    const found = {
      userId: 9,
      username: 'Invented Other',
      countryCode: 'NO',
      globalRank: 1,
      avatar: null,
      lookedUpAt: 0,
    };
    call.mockImplementation(async (channel: string) =>
      channel === 'osuApi.knownPlayers'
        ? [found]
        : {
            user: {
              ...website().player.online!,
              username: 'Invented Other',
              badges: 0,
              badgeList: [],
              monthlyPlayCounts: [],
            },
            avatar: null,
            cover: null,
            badges: [],
            unread: [],
          },
    );
    const { draw, player } = studio();
    draw(1, null);
    one('[data-studio="player-fill"]').click();
    await vi.waitFor(() => expect(one('.player-fill__row')).not.toBeNull());
    draw(1);
    one('.player-fill__row').click();
    await vi.waitFor(() => expect(player(0)?.name).toBe('Invented Other'));
    const later = website({
      badges: 2,
      monthlyPlayCounts: [...MONTHS, { month: '2026-01', count: 1 }],
    }).player.online;
    const shown = playerValues(player(0), { name: 'Replay Player', online: later });
    expect(shown.badges).toEqual({ list: [], total: 0 });
    expect(shown.monthly).toEqual([]);
  });
});
