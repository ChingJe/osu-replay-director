/**
 * The marks of a clip whose badges and months are its own alone (`ownBadgesOnly`,
 * `ownMonthlyOnly`): what it shows, how edits keep and take away the marks, and that what was
 * stored without them means what it did.
 */
import { describe, expect, it } from 'vitest';
import type { OsuUser } from '../src/api-osu.ts';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import type { EditTimeline, ElementClip, SceneClip } from '../src/edit/edit-timeline.ts';
import { removeAssetUses } from '../src/edit/index.ts';
import { firstProblem } from '../src/field-checks.ts';
import { playerValues } from '../src/scenes/player-values.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import {
  checkPlayerOverrides,
  overriddenFields,
  playerPictures,
} from '../src/styles/player-overrides.ts';
import type { PlayerOverrides } from '../src/styles/player-overrides.ts';
import { clipOf, ok, refused } from './edit-ops-fixtures.ts';
import { element, scene, timeline, videoTrack } from './edit-fixtures.ts';

const PICTURE = 'd'.repeat(64);
const FILE = { sha256: PICTURE, type: 'png' as const, name: 'cup.png' };
const ADDED = { id: 'a', picture: FILE, label: 'Cup' };

/** A profile that lists 8 of its 20 badges. */
const user = (patch: Partial<OsuUser> = {}): OsuUser => ({
  userId: 7,
  username: 'Invented Player',
  countryCode: 'NO',
  avatarUrl: null,
  globalRank: 1,
  countryRank: 1,
  pp: 1,
  accuracy: 1,
  playCount: 1,
  playTimeSeconds: 1,
  level: 1,
  badges: 20,
  badgeList: Array.from({ length: 8 }, (_, index) => ({
    imageUrl: `https://assets.ppy.sh/profile-badges/${index}.png`,
    description: `Badge ${index}`,
  })),
  coverUrl: null,
  countryName: 'Norway',
  monthlyPlayCounts: [
    { month: '2025-01', count: 10 },
    { month: '2025-02', count: 20 },
  ],
  fetchedAt: 0,
  ...patch,
});

const shown = (player: PlayerOverrides | undefined, online: OsuUser | null = user()) => {
  const values = playerValues(player, { name: 'Replay Player', online });
  return { badges: values.badges, monthly: values.monthly };
};

describe('a clip whose badges and months are its own', () => {
  it('shows none of the website’s, neither an entry nor the number of them', () => {
    const marks: PlayerOverrides = { ownBadgesOnly: true, ownMonthlyOnly: true };
    expect(shown(marks)).toEqual({ badges: { list: [], total: 0 }, monthly: [] });
    expect(shown(marks, null)).toEqual({ badges: { list: [], total: 0 }, monthly: [] });
  });

  it('shows its own alone', () => {
    const player: PlayerOverrides = {
      ownBadgesOnly: true,
      badges: { removed: [], added: [ADDED] },
      ownMonthlyOnly: true,
      monthly: { '2024-12': 3 },
    };
    expect(shown(player)).toEqual({
      badges: { list: [{ key: 'a', own: FILE, description: 'Cup' }], total: 1 },
      monthly: [{ month: '2024-12', count: 3 }],
    });
  });

  it('keeps each mark to its own list', () => {
    expect(shown({ ownBadgesOnly: true }).monthly).toHaveLength(2);
    expect(shown({ ownMonthlyOnly: true }).badges!.total).toBe(20);
  });

  it('counts a mark as a value of the clip’s own', () => {
    expect(overriddenFields({ ownBadgesOnly: true, ownMonthlyOnly: true })).toEqual([
      'badges',
      'monthly',
    ]);
  });
});

describe('what was stored without the marks', () => {
  /** A clip's player values as a release wrote them. */
  const STORED = JSON.parse(
    `{"badges":{"removed":["https://assets.ppy.sh/profile-badges/0.png"],"added":[{"id":"b1k2","picture":{"sha256":"${PICTURE}","type":"png","name":"cup.png"},"label":"Cup"}]},"monthly":{"2025-02":5,"2025-03":6}}`,
  ) as PlayerOverrides;

  it('is accepted, and means the website’s with the clip’s changes', () => {
    expect(firstProblem(() => checkPlayerOverrides(STORED, 'player'))).toBeNull();
    const values = shown(STORED);
    expect(values.badges!.list.map((badge) => badge.description)).toEqual([
      ...Array.from({ length: 7 }, (_, index) => `Badge ${index + 1}`),
      'Cup',
    ]);
    expect(values.badges!.total).toBe(20);
    expect(values.monthly).toEqual([
      { month: '2025-01', count: 10 },
      { month: '2025-02', count: 5 },
      { month: '2025-03', count: 6 },
    ]);
  });
});

describe('the stored marks', () => {
  it.each(['ownBadgesOnly', 'ownMonthlyOnly'])('%s is true or left out', (mark) => {
    expect(firstProblem(() => checkPlayerOverrides({ [mark]: true }, 'player'))).toBeNull();
    expect(firstProblem(() => checkPlayerOverrides({ [mark]: false }, 'player'))).toContain(
      `player.${mark}`,
    );
  });
});

const FILLED: PlayerOverrides = {
  name: 'Filled Player',
  ownBadgesOnly: true,
  badges: { removed: [], added: [ADDED] },
  ownMonthlyOnly: true,
  monthly: { '2024-12': 3 },
};

/** A player tag, which offers neither list, and two player cards, which offer both. */
const clips = (): EditTimeline =>
  timeline({
    video: [
      videoTrack('tags', [element('tag', 'playerInfo', 0, 4000)]),
      videoTrack('cards', [
        scene('one', 9000, 3000, { scene: 'playerCard' }),
        scene('two', 12_000, 3000, { scene: 'playerCard' }),
      ]),
    ],
  });

const playerOf = (tl: EditTimeline, id: string): PlayerOverrides | undefined =>
  (clipOf(tl, id) as ElementClip | SceneClip).player;

const filled = (): EditTimeline =>
  ok(clips(), { op: 'fillPlayer', clips: ['tag', 'one', 'two'], player: FILLED }).timeline;

describe('editing the marked lists', () => {
  it('is filled with the marks only on the clips that offer the lists', () => {
    const tl = filled();
    expect(playerOf(tl, 'tag')).toEqual({ name: 'Filled Player' });
    expect(playerOf(tl, 'one')).toEqual(FILLED);
    expect(editTimelineProblem(tl, { looks: 'stored', assets: [] })).toBeNull();
  });

  it('keeps the mark when entries change, and when the last one is taken away', () => {
    const changed = ok(filled(), {
      op: 'setPlayer',
      clips: ['one'],
      field: 'monthly',
      value: { '2024-12': 4 },
    }).timeline;
    expect(playerOf(changed, 'one')).toMatchObject({ ownMonthlyOnly: true });
    let none = changed;
    for (const field of ['badges', 'monthly'] as const) {
      none = ok(none, { op: 'setPlayer', clips: ['one'], field, value: undefined }).timeline;
    }
    expect(playerOf(none, 'one')).toEqual({
      name: 'Filled Player',
      ownBadgesOnly: true,
      ownMonthlyOnly: true,
    });
    expect(playerOf(none, 'two')).toEqual(FILLED);
  });

  it('takes the mark away with the values when the field is reset, on that clip alone', () => {
    const reset = ok(filled(), { op: 'resetPlayer', clips: ['one'], fields: ['badges'] }).timeline;
    expect(playerOf(reset, 'one')).toEqual({
      name: 'Filled Player',
      ownMonthlyOnly: true,
      monthly: { '2024-12': 3 },
    });
    expect(playerOf(reset, 'two')).toEqual(FILLED);
  });

  it('takes away a mark that stands alone, by the field and by all of them', () => {
    let tl = filled();
    for (const field of ['badges', 'monthly'] as const) {
      tl = ok(tl, { op: 'setPlayer', clips: ['one'], field, value: undefined }).timeline;
    }
    const field = ok(tl, { op: 'resetPlayer', clips: ['one'], fields: ['badges'] }).timeline;
    expect(playerOf(field, 'one')).toEqual({ name: 'Filled Player', ownMonthlyOnly: true });
    const all = ok(tl, { op: 'resetPlayer', clips: ['one'] }).timeline;
    expect(clipOf(all, 'one')).not.toHaveProperty('player');
    expect(refused(all, { op: 'resetPlayer', clips: ['one'] })).toMatch(/has no player value/);
  });

  it('keeps the mark when the file of a badge is taken out of the project', () => {
    const removal = removeAssetUses(filled(), PICTURE, BUILTIN_STYLES);
    if (!removal.ok) throw new Error(removal.reason);
    const player = playerOf(removal.timeline, 'one')!;
    expect(playerPictures(player)).toEqual([]);
    expect(player.ownBadgesOnly).toBe(true);
    expect(shown(player).badges!.total).toBe(0);
  });

  const counted = (player: PlayerOverrides): EditTimeline =>
    ok(clips(), { op: 'fillPlayer', clips: ['one', 'two'], player }).timeline;

  it('counts one badge less when the file of one is taken out, none when it was the last', () => {
    const other = { ...ADDED, id: 'b', picture: { ...FILE, sha256: 'e'.repeat(64) } };
    let tl = counted({
      ownBadgesOnly: true,
      badges: { removed: [], added: [ADDED, other], unlisted: 12 },
    });
    for (const [sha256, total] of [
      [PICTURE, 13],
      [other.picture.sha256, 0],
    ] as const) {
      const removal = removeAssetUses(tl, sha256, BUILTIN_STYLES);
      if (!removal.ok) throw new Error(removal.reason);
      tl = removal.timeline;
      expect(shown(playerOf(tl, 'one')).badges!.total).toBe(total);
    }
    expect(playerOf(tl, 'one')).toEqual({ ownBadgesOnly: true });
  });

  it('keeps the badges only counted when another file of the clip is taken out', () => {
    const tl = counted({
      ownBadgesOnly: true,
      avatar: { asset: FILE, frame: { x: 0, y: 0, scale: 1 } },
      badges: { removed: [], added: [], unlisted: 20 },
    });
    const removal = removeAssetUses(tl, PICTURE, BUILTIN_STYLES);
    if (!removal.ok) throw new Error(removal.reason);
    expect(playerOf(removal.timeline, 'one')).toEqual({
      ownBadgesOnly: true,
      badges: { removed: [], added: [], unlisted: 20 },
    });
  });

  it('copies the marks to both halves of a split', () => {
    const split = ok(filled(), { op: 'split', clips: ['one'], at: 10_000, alone: true }).timeline;
    const halves = split.video[1]!.clips.filter((clip) => clip.start < 12_000) as SceneClip[];
    expect(halves.map((clip) => clip.player)).toEqual([FILLED, FILLED]);
  });
});
