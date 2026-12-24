/**
 * The badges and the plays per month a clip can change (`PlayerOverrides.badges`, `.monthly`):
 * what the stored shape accepts, what a clip shows of the website's lists with its own changes on
 * them, and the values a style reads (`player.badgeImages`, `player.monthlyPlays`, `player.badges`).
 */
import { describe, expect, it } from 'vitest';
import type { OsuUser } from '../src/api-osu.ts';
import { firstProblem } from '../src/field-checks.ts';
import { playerValues, sceneDataForCard } from '../src/scenes/player-values.ts';
import { sceneText } from '../src/scenes/scene-data.ts';
import {
  PLAYER_LIST_LIMITS,
  badgeLabelOf,
  checkPlayerBadges,
  checkPlayerMonthly,
  shownBadges,
  shownMonthly,
} from '../src/styles/player-lists.ts';
import { checkPlayerOverrides, playerPictures } from '../src/styles/player-overrides.ts';
import { sceneValues } from '../src/style-packs/run/scene-values.ts';
import type { Item } from '../src/style-packs/run/values.ts';
import { sampleSceneData } from '../../../test-support/scene-data.ts';

const FILE = { sha256: 'c'.repeat(64), type: 'png' as const, name: 'badge.png' };
const WEBSITE = [
  { imageUrl: 'https://assets.example/b1.png', description: 'First' },
  { imageUrl: 'https://assets.example/b2.png', description: 'Second' },
  { imageUrl: 'https://assets.example/b3.png', description: 'Third' },
];
const problem = (check: () => void): string | null => firstProblem(check);

describe('the stored badges', () => {
  it('are checked: addresses once each, added badges with a picture, something to change', () => {
    const ok = { removed: [WEBSITE[0]!.imageUrl], added: [{ id: 'a', picture: FILE, label: '' }] };
    expect(problem(() => checkPlayerBadges(ok, 'badges'))).toBeNull();
    const gif = { id: 'a', picture: { ...FILE, type: 'gif' }, label: '' };
    expect(problem(() => checkPlayerBadges({ removed: [], added: [gif] }, 'badges'))).toBeNull();
    expect(problem(() => checkPlayerBadges({ removed: [], added: [] }, 'badges'))).toContain(
      'changes nothing',
    );
    expect(
      problem(() => checkPlayerBadges({ removed: ['x', 'x'], added: [] }, 'badges')),
    ).toContain('different');
    expect(
      problem(() =>
        checkPlayerBadges({ removed: [], added: [{ id: 'a b', picture: FILE, label: '' }] }, 'b'),
      ),
    ).toContain('letters, digits');
    expect(
      problem(() =>
        checkPlayerBadges(
          { removed: [], added: [{ id: 'a', picture: { ...FILE, type: 'mp4' }, label: '' }] },
          'b',
        ),
      ),
    ).toContain('picture.type');
    const label = 'x'.repeat(PLAYER_LIST_LIMITS.badgeLabel + 1);
    expect(
      problem(() =>
        checkPlayerBadges({ removed: [], added: [{ id: 'a', picture: FILE, label }] }, 'b'),
      ),
    ).toContain('label');
    const many = Array.from({ length: PLAYER_LIST_LIMITS.addedBadges + 1 }, (_, i) => ({
      id: `n${i}`,
      picture: FILE,
      label: '',
    }));
    expect(problem(() => checkPlayerBadges({ removed: [], added: many }, 'b'))).toContain(
      'at most',
    );
  });

  it('count their pictures as files of the clip', () => {
    expect(
      playerPictures({ badges: { removed: [], added: [{ id: 'a', picture: FILE, label: '' }] } }),
    ).toEqual([FILE]);
  });
});

describe('the description of a badge made from a picture file', () => {
  const stored = (label: string) =>
    problem(() =>
      checkPlayerBadges({ removed: [], added: [{ id: 'a', picture: FILE, label }] }, 'b'),
    );

  it('is the file name without its extension', () => {
    expect(badgeLabelOf('Winner 2024.png')).toBe('Winner 2024');
    expect(badgeLabelOf('archive.tar.webp')).toBe('archive.tar');
    expect(badgeLabelOf('.hidden')).toBe('.hidden');
  });

  it('is cut to what a badge may hold, and a long file name is stored', () => {
    const name = `${'Screenshot 2024-03-12 at 10.22.33 '.repeat(4)}.png`;
    const label = badgeLabelOf(name);
    expect(label.length).toBe(PLAYER_LIST_LIMITS.badgeLabel);
    expect(label.startsWith('Screenshot 2024-03-12')).toBe(true);
    expect(stored(label)).toBeNull();
    // The name as the picture has it (255 characters) is refused: the cut is what makes it fit.
    expect(stored(name)).toContain('label');
  });

  it('never cuts a character in two', () => {
    // 21 two-unit characters are 42 units: twenty fit.
    const label = badgeLabelOf(`${'\u{1d11e}'.repeat(21)}.png`);
    expect([...label]).toHaveLength(20);
    expect(stored(label)).toBeNull();
  });
});

describe('the stored plays per month', () => {
  it('are checked: months written YYYY-MM with a whole count, and at least one', () => {
    expect(problem(() => checkPlayerMonthly({ '2024-01': 5, '2023-12': 0 }, 'm'))).toBeNull();
    expect(problem(() => checkPlayerMonthly({}, 'm'))).toContain('no month');
    expect(problem(() => checkPlayerMonthly({ '2024-13': 5 }, 'm'))).toContain('YYYY-MM');
    expect(problem(() => checkPlayerMonthly({ 'Jan 2024': 5 }, 'm'))).toContain('YYYY-MM');
    expect(problem(() => checkPlayerMonthly({ '2024-01': -1 }, 'm'))).toContain('m.2024-01');
    expect(problem(() => checkPlayerMonthly({ '2024-01': 1.5 }, 'm'))).toContain('m.2024-01');
    expect(
      problem(() => checkPlayerMonthly({ '2024-01': PLAYER_LIST_LIMITS.count.max + 1 }, 'm')),
    ).toContain('m.2024-01');
  });

  it('are fields of the player overrides, with the pp gain', () => {
    expect(
      problem(() =>
        checkPlayerOverrides(
          { monthly: { '2024-01': 1 }, ppGain: 12.5, badges: { removed: ['x'], added: [] } },
          'p',
        ),
      ),
    ).toBeNull();
    expect(problem(() => checkPlayerOverrides({ ppGain: -1 }, 'p'))).toContain('p.ppGain');
    expect(problem(() => checkPlayerOverrides({ ppGain: 100_001 }, 'p'))).toContain('p.ppGain');
  });
});

describe('the badges only counted', () => {
  const counted = (unlisted: unknown): string | null =>
    problem(() => checkPlayerBadges({ removed: [], added: [], unlisted }, 'badges'));

  it('are a whole number from 1 up to the limit of the counts, and a change by themselves', () => {
    expect(counted(1)).toBeNull();
    expect(counted(999_999_999)).toBeNull();
    for (const wrong of [0, -1, 1.5, 1_000_000_000, '3', null, undefined]) {
      expect(counted(wrong), String(wrong)).not.toBeNull();
    }
  });
});

describe('the badges a clip shows', () => {
  it("are the website's when nothing was changed", () => {
    expect(shownBadges(undefined, WEBSITE, 3)).toEqual({
      list: WEBSITE.map((b) => ({ key: b.imageUrl, own: null, description: b.description })),
      total: 3,
    });
  });

  it("leave a badge off and add the user's own after the rest, and count them", () => {
    const shown = shownBadges(
      { removed: [WEBSITE[1]!.imageUrl], added: [{ id: 'mine', picture: FILE, label: 'Mine' }] },
      WEBSITE,
      3,
    );
    expect(shown.list.map((b) => b.description)).toEqual(['First', 'Third', 'Mine']);
    expect(shown.list[2]!.own).toEqual(FILE);
    expect(shown.total).toBe(3);
  });

  it("count the website's badges beyond the ones it lists, and never go below none", () => {
    // The player has 12 badges, 3 listed: one listed badge off leaves 11.
    expect(shownBadges({ removed: [WEBSITE[0]!.imageUrl], added: [] }, WEBSITE, 12).total).toBe(11);
    expect(
      shownBadges({ removed: WEBSITE.map((b) => b.imageUrl), added: [] }, WEBSITE, 1).total,
    ).toBe(0);
  });

  it('count those in no list', () => {
    const badges = { removed: [], added: [{ id: 'mine', picture: FILE, label: '' }] };
    expect(shownBadges({ ...badges, unlisted: 12 }, [], 0)).toMatchObject({ total: 13 });
    expect(shownBadges({ removed: [], added: [], unlisted: 20 }, [], 0)).toEqual({
      list: [],
      total: 20,
    });
  });

  it('ignore an address the website does not list now', () => {
    expect(shownBadges({ removed: ['https://gone'], added: [] }, WEBSITE, 3).list).toHaveLength(3);
  });
});

describe('the plays per month a clip shows', () => {
  const website = [
    { month: '2024-01', count: 10 },
    { month: '2024-02', count: 20 },
    { month: '2024-04', count: 40 },
  ];

  it("are the website's when nothing was typed", () => {
    expect(shownMonthly(undefined, website)).toEqual(website);
  });

  it('take the typed count for a month and put a month the website lacks in its place', () => {
    expect(shownMonthly({ '2024-02': 0, '2024-03': 33 }, website)).toEqual([
      { month: '2024-01', count: 10 },
      { month: '2024-02', count: 0 },
      { month: '2024-03', count: 33 },
      { month: '2024-04', count: 40 },
    ]);
  });
});

describe('what a card reads of the lists', () => {
  const base = (): ReturnType<typeof sampleSceneData> => {
    const data = sampleSceneData({ online: true, failed: false });
    const user = {
      ...data.player.online!,
      badges: 5,
      badgeList: WEBSITE,
      monthlyPlayCounts: [
        { month: '2024-01', count: 100 },
        { month: '2024-02', count: 200 },
      ],
    } as OsuUser;
    data.player.online = user;
    // The pictures the card has downloaded, by address.
    data.pictures = Object.fromEntries(WEBSITE.map((b, i) => [b.imageUrl, `${i}`.repeat(64)]));
    return data;
  };

  it("are the website's for a card with nothing typed", () => {
    const values = sceneValues(base());
    expect((values.get('player.badgeImages') as readonly Item[]).map((i) => i.description)).toEqual(
      ['First', 'Second', 'Third'],
    );
    expect(values.get('player.badges')).toBe('5');
    expect((values.get('player.monthlyPlays') as readonly Item[]).map((i) => i.count)).toEqual([
      100, 200,
    ]);
  });

  it("are the card's own once typed, and the data is not changed", () => {
    const data = base();
    const typed = sceneDataForCard(data, {
      player: {
        badges: {
          removed: [WEBSITE[0]!.imageUrl],
          added: [{ id: 'mine', picture: FILE, label: 'Mine' }],
        },
        monthly: { '2024-02': 7, '2024-03': 9 },
      },
    });
    const values = sceneValues(typed);
    const badges = values.get('player.badgeImages') as readonly Item[];
    expect(badges.map((i) => i.description)).toEqual(['Second', 'Third', 'Mine']);
    expect(badges[2]!.image).toEqual({ kind: 'image', source: 'library', id: FILE.sha256 });
    expect(sceneText(typed, 'player.badges')).toBe('5');
    expect((values.get('player.monthlyPlays') as readonly Item[]).map((i) => i.count)).toEqual([
      100, 7, 9,
    ]);
    expect(sceneText(data, 'player.badges')).toBe('5');
    expect(
      (sceneValues(data).get('player.monthlyPlays') as readonly Item[]).map((i) => i.count),
    ).toEqual([100, 200]);
  });

  it("say a badge that was not downloaded is not drawn, and a badge of the user's own needs no download", () => {
    const data = base();
    data.pictures = {};
    const typed = sceneDataForCard(data, {
      player: { badges: { removed: [], added: [{ id: 'mine', picture: FILE, label: '' }] } },
    });
    const images = sceneValues(typed).get('player.badgeImages') as readonly Item[];
    expect(images).toHaveLength(1);
    expect(images[0]!.description).toBe('');
  });

  it("count the user's own badges for a player the website does not know", () => {
    const data = sampleSceneData({ online: false, failed: false });
    expect(sceneText(data, 'player.badges')).toBeNull();
    const typed = sceneDataForCard(data, {
      player: { badges: { removed: [], added: [{ id: 'mine', picture: FILE, label: '' }] } },
    });
    expect(sceneText(typed, 'player.badges')).toBe('1');
    expect(
      playerValues(typed.player.overrides, { name: 'x', online: null }).badges?.list,
    ).toHaveLength(1);
  });
});
