/**
 * A play's scene data built from the widgets' sources, and its online part: the place on the
 * beatmap's leaderboard, the best scores with this play inserted, and the total pp.
 */
import { describe, expect, it } from 'vitest';
import type { LeaderboardSource, OsuScore, PlayIdentity, WidgetSources } from '@ord/core';
import { buildSceneData, scenePlayOf } from '../src/scenes/build-scene-data.ts';
import type { SceneDataInput } from '../src/scenes/build-scene-data.ts';
import {
  DEFAULT_BOARD_QUERY,
  LEADERBOARD_SIZE,
  playerValues,
  sceneText,
  shownTopPlaysFrom,
  widgetFrameAt,
} from '@ord/core';
import { leaderboardSource } from '../src/playback/board-pool.ts';
import { sceneOnline } from '../src/scenes/scene-online.ts';
import type { SceneOnlineInput } from '../src/scenes/scene-online.ts';
import {
  SAMPLE_PLAYED_AT,
  SAMPLE_USER,
  sampleScore,
  sampleSceneData,
} from '../../../test-support/scene-data.ts';

/** The website's beatmap of the sample play. */
const ONLINE_BEATMAP = sampleSceneData({ online: true, failed: false }).beatmap.online!;

/**
 * What a test changes of the online input: the board the card ranks the play among is given by its
 * parts, as the tests of the place on the leaderboard were written.
 */
interface Change extends Partial<Omit<SceneOnlineInput, 'board'>> {
  leaderboard?: readonly OsuScore[] | null;
  leaderboardLimits?: readonly OsuScore[];
  leaderboardOrder?: LeaderboardSource['order'];
  leaderboardSize?: LeaderboardSource['size'];
  leaderboardFilter?: string;
  leaderboardKnownFrom?: number;
}

/** The online input of the sample play, changed by `overrides`. */
function onlineInput(overrides: Change = {}): SceneOnlineInput {
  const {
    leaderboard = [
      sampleScore(571.2, { userId: 77, username: 'tidepool', beatmapId: 9001 }),
      sampleScore(560, { userId: 78, username: 'harbour', beatmapId: 9001 }),
    ],
    leaderboardLimits = [],
    leaderboardOrder = 'score',
    leaderboardSize,
    leaderboardFilter,
    leaderboardKnownFrom,
    ...rest
  } = overrides;
  const board: LeaderboardSource | null =
    leaderboard === null
      ? null
      : {
          scores: [...leaderboard],
          limits: [...leaderboardLimits],
          order: leaderboardOrder,
          ...(leaderboardSize === undefined ? {} : { size: leaderboardSize }),
          ...(leaderboardKnownFrom === undefined ? {} : { knownFrom: leaderboardKnownFrom }),
          ...(leaderboardFilter === undefined ? {} : { filter: leaderboardFilter }),
        };
  return {
    player: SAMPLE_USER,
    board,
    topPlays: [642, 611, 598, 571].map((pp, i) => sampleScore(pp, { beatmapId: 8000 + i })),
    beatmap: ONLINE_BEATMAP,
    pp: 584.3,
    // Above the leaderboard's scores unless a test says otherwise.
    score: 1_000_000,
    failed: false,
    // The mods the sample scores have.
    mods: ['HD', 'DT'],
    client: 'lazer',
    ...rest,
  };
}

describe('sceneOnline', () => {
  it('has nothing without the API', () => {
    expect(sceneOnline(onlineInput({ player: null, leaderboard: null }))).toBeNull();
  });

  describe('the place on the leaderboard, as the game lists it', () => {
    /** A score of another player with the given total (and a pp that says the opposite order). */
    const rival = (i: number, totalScore: number, extra: Parameters<typeof sampleScore>[1] = {}) =>
      sampleScore(1000 - i, { userId: 100 + i, beatmapId: 9001, totalScore, ...extra });
    /** `count` rivals, the best first, totals counting down from 2,000,000 by 1,000. */
    const board = (count: number) =>
      Array.from({ length: count }, (_, i) => rival(i, 2_000_000 - i * 1000));
    const place = (overrides: Change) => sceneOnline(onlineInput(overrides))!.leaderboardRank;

    it('ranks by score, not by pp', () => {
      // Rival A has the higher pp and the lower score: by score the play (1,000,000) is above A
      // and below B.
      const leaderboard = [
        sampleScore(900, { userId: 1, beatmapId: 9001, totalScore: 800_000 }),
        sampleScore(100, { userId: 2, beatmapId: 9001, totalScore: 1_200_000 }),
      ];
      expect(place({ leaderboard, pp: 950, score: 1_000_000 })).toBe(2);
      // The same pp as the play's pp order would give a different place.
      expect(place({ leaderboard, pp: 50, score: 1_000_000 })).toBe(2);
      expect(place({ leaderboard, pp: 950, score: 1_300_000 })).toBe(1);
      expect(place({ leaderboard, pp: 950, score: 700_000 })).toBe(3);
    });

    it('does not need the play’s pp', () => {
      expect(place({ leaderboard: board(3), pp: null, score: 2_500_000 })).toBe(1);
    });

    it('shows the places the board lists, as many as its size says', () => {
      // 49 scores above the play: it is 50th; 50 above, 51st (a board of 100 lists it).
      const sixty = board(60);
      expect(place({ leaderboard: sixty, score: 2_000_000 - 48_500 })).toBe(50);
      expect(place({ leaderboard: sixty, score: 2_000_000 - 49_500 })).toBe(51);
      expect(place({ leaderboard: board(10), score: 1 })).toBe(11);
      // A board of 50 lists 50 of the 60 scores and the place below them is not known.
      expect(place({ leaderboard: sixty, leaderboardSize: 50, score: 2_000_000 - 48_500 })).toBe(
        50,
      );
      expect(
        place({ leaderboard: sixty, leaderboardSize: 50, score: 2_000_000 - 49_500 }),
      ).toBeNull();
    });

    it('is the place the leaderboard element gives the row: ranked by its order, ties below', () => {
      // By pp the play (584.3 pp) is among the pp of the scores, whatever their totals are.
      const byPp = [
        sampleScore(900, { userId: 1, beatmapId: 9001, totalScore: 100 }),
        sampleScore(500, { userId: 2, beatmapId: 9001, totalScore: 9_000_000 }),
      ];
      expect(place({ leaderboard: byPp, leaderboardOrder: 'pp', pp: 584.3, score: 1 })).toBe(2);
      expect(place({ leaderboard: byPp, leaderboardOrder: 'score', pp: 584.3, score: 1 })).toBe(3);
      // A tie does not overtake: the row is below a score of the same value.
      expect(place({ leaderboard: byPp, leaderboardOrder: 'pp', pp: 500, score: 1 })).toBe(3);
    });

    it('says which mods a place is among when the board is filtered', () => {
      const online = (leaderboardFilter?: string) =>
        sceneOnline(
          onlineInput({
            leaderboard: board(2),
            score: 1,
            ...(leaderboardFilter === undefined ? {} : { leaderboardFilter }),
          }),
        )!;
      expect(online().leaderboardFilter).toBeNull();
      expect(online('').leaderboardFilter).toBeNull();
      expect(online('HDDT').leaderboardFilter).toBe('HDDT');
      expect(online('HDDT, DT').leaderboardFilter).toBe('HDDT, DT');
      // No place, nothing to say it is among.
      const failed = sceneOnline(
        onlineInput({ leaderboard: board(2), failed: true, leaderboardFilter: 'HDDT' }),
      )!;
      expect(failed.leaderboardRank).toBeNull();
      expect(failed.leaderboardFilter).toBeNull();
    });

    it('is not known below a leaderboard that came back full, and is known above its last score', () => {
      const full = board(LEADERBOARD_SIZE);
      const last = full.at(-1)!;
      const placed = (score: number, limits = [last]) =>
        place({ leaderboard: full, leaderboardLimits: limits, score });
      expect(placed(1)).toBeNull();
      expect(placed(2_000_000 + 1)).toBe(1);
      // Unseen scores may tie with the last one.
      expect(placed(last.totalScore)).toBeNull();
      // A request that came back short lists the whole board.
      expect(placed(1, [])).toBe(LEADERBOARD_SIZE + 1);
      expect(place({ leaderboard: board(20), leaderboardLimits: [], score: 1 })).toBe(21);
      // A job made when the application asked for 20: the 20th is its limit.
      const twenty = board(20);
      expect(place({ leaderboard: twenty, leaderboardLimits: [twenty[19]!], score: 1 })).toBeNull();
    });

    it('counts the player’s own score as the leaderboard element does, and ranks a stable play by stable’s total', () => {
      const own = sampleScore(700, { beatmapId: 9001, totalScore: 9_000_000 });
      expect(place({ leaderboard: [own, ...board(3)], score: 2_500_000 })).toBe(2);
      expect(place({ leaderboard: [own, ...board(3)], score: 9_500_000 })).toBe(1);
      expect(place({ leaderboard: [own, ...board(3)], score: 1_999_500 })).toBe(3);
      // Stable: the legacy total counts; a score set only in lazer (none) is left out.
      const stable = [
        rival(0, 5_000_000, { legacyTotalScore: 3_000_000, legacyScoreId: 1 }),
        rival(1, 5_000_000, { legacyTotalScore: 1_000_000, legacyScoreId: 2 }),
        rival(2, 9_000_000),
      ];
      expect(place({ client: 'stable', leaderboard: stable, score: 2_000_000 })).toBe(2);
      // The lazer play reads the standardised totals: every one of them is above.
      expect(place({ client: 'lazer', leaderboard: stable, score: 2_000_000 })).toBe(4);
    });

    it('is not known without a total to compare with, a score, a player or for a failed play', () => {
      const lazerOnly = [rival(0, 5_000_000), rival(1, 4_000_000)];
      // Stable's board has scores, none with a stable total: nothing to rank against.
      expect(place({ client: 'stable', leaderboard: lazerOnly, score: 100 })).toBeNull();
      // An empty board has no one above the play.
      expect(place({ leaderboard: [], score: 100 })).toBe(1);
      expect(place({ leaderboard: null, score: 100 })).toBeNull();
      expect(place({ score: null })).toBeNull();
      expect(place({ player: null })).toBeNull();
      expect(place({ failed: true })).toBeNull();
    });

    it('never says who was first before', () => {
      expect(sceneOnline(onlineInput())!.leaderboardRank).toBe(1);
      expect(sceneOnline(onlineInput())!.previousFirst).toBeNull();
      expect(sceneOnline(onlineInput({ leaderboard: [] }))!.previousFirst).toBeNull();
    });
  });

  it('inserts the play among the best scores and works out the total pp', () => {
    const input = onlineInput();
    const online = sceneOnline(input)!;
    expect(online.topPlayIndex).toBe(3);
    expect(online.totalPpBefore).toBe(SAMPLE_USER.pp!);
    // 642 + 611 × 0.95 + 598 × 0.95² + 584.3 × 0.95³ + 571 × 0.95⁴, less the old sum.
    const after = 642 + 611 * 0.95 + 598 * 0.95 ** 2 + 584.3 * 0.95 ** 3 + 571 * 0.95 ** 4;
    const old = 642 + 611 * 0.95 + 598 * 0.95 ** 2 + 571 * 0.95 ** 3;
    expect(online.totalPpAfter).toBeCloseTo(SAMPLE_USER.pp! - old + after, 6);
  });

  it('replaces the score of the same beatmap only when the play is better', () => {
    const worse = sampleScore(500, { beatmapId: 9001 });
    const better = sampleScore(600, { beatmapId: 9001 });
    const replaced = sceneOnline(onlineInput({ topPlays: [better, worse] }))!;
    expect(replaced.topPlayIndex).toBeNull();
    expect(replaced.totalPpAfter).toBeNull();
    const kept = sceneOnline(
      onlineInput({ topPlays: [better, sampleScore(500, { beatmapId: 1 }), worse] }),
    );
    expect(kept!.topPlayIndex).toBeNull();
    const upgraded = sceneOnline(
      onlineInput({ topPlays: [sampleScore(650, { beatmapId: 1 }), worse] }),
    )!;
    expect(upgraded.topPlays.map((s) => s.pp)).toEqual([650]);
    expect(upgraded.topPlayIndex).toBe(1);
    expect(upgraded.totalPpAfter).toBeCloseTo(
      SAMPLE_USER.pp! - (650 + 500 * 0.95) + (650 + 584.3 * 0.95),
      6,
    );
  });

  describe('a play that is already the player’s score on the website', () => {
    // The player's score on this beatmap is the play being rendered, uploaded earlier.
    const own = (pp: number) => sampleScore(pp, { beatmapId: 9001 });
    const uploaded = (pp: number) =>
      onlineInput({
        topPlays: [642, 611, 598]
          .map((p, i) => sampleScore(p, { beatmapId: 8000 + i }))
          .concat([own(pp)]),
        leaderboard: [
          sampleScore(571.2, { userId: 77, username: 'tidepool', beatmapId: 9001 }),
          own(pp),
        ],
      });

    it('takes the place the uploaded score has, once, and leaves the total pp as it is', () => {
      const online = sceneOnline(uploaded(584.4))!;
      // 584.4 and 584.3 round to the same pp: this play is that score, at its place (4th).
      expect(online.topPlayIndex).toBe(3);
      expect(online.topPlays.map((score) => score.pp)).toEqual([642, 611, 598]);
      expect(online.topPlays.some((score) => score.beatmapId === 9001)).toBe(false);
      expect(online.totalPpBefore).toBe(SAMPLE_USER.pp!);
      expect(online.totalPpAfter).toBe(SAMPLE_USER.pp!);
    });

    describe('is placed among best scores of the card by the website’s pp', () => {
      // The website has this play at 300.9, between 301 and 300.5; the local calculation gives
      // 300.45 (within the tolerance of the same play), which alone would put it below 300.5.
      const among = (localPp: number | null) =>
        onlineInput({
          pp: localPp,
          topPlays: [
            sampleScore(301, { beatmapId: 8000 }),
            own(300.9),
            sampleScore(300.5, { beatmapId: 8001 }),
          ],
        });
      const placed = (online: ReturnType<typeof sceneOnline>, added: boolean) =>
        shownTopPlaysFrom({
          online,
          own: added
            ? {
                edits: {},
                added: [{ id: 'n', title: 't', mods: '', accuracy: 0.9, pp: 100 }],
              }
            : undefined,
          playPp: 300.45,
          player: playerValues(undefined, { name: 'p', online: SAMPLE_USER }),
          typedPp: false,
        }).index;

      it('keeps the place before and after the list is edited', () => {
        const online = sceneOnline(among(300.45))!;
        expect(online.topPlayIndex).toBe(1);
        expect(online.countsAs).toEqual({ pp: 300.9, supersededPp: 300.9 });
        expect(placed(online, false)).toBe(1);
        expect(placed(online, true)).toBe(1);
      });

      it('keeps the local pp for a play the website does not have', () => {
        const input = onlineInput({
          pp: 300.7,
          topPlays: [
            sampleScore(301, { beatmapId: 8000 }),
            sampleScore(300.5, { beatmapId: 8001 }),
          ],
        });
        const online = sceneOnline(input)!;
        expect(online.countsAs).toEqual({ pp: 300.7, supersededPp: null });
        expect(placed(online, true)).toBe(1);
      });

      it('goes after the website’s scores of the same pp, as a tie does', () => {
        const input = onlineInput({
          pp: 300.55,
          topPlays: [
            sampleScore(300.5, { beatmapId: 8000 }),
            own(300.5),
            sampleScore(300.5, { beatmapId: 8001 }),
          ],
        });
        const online = sceneOnline(input)!;
        expect(online.topPlayIndex).toBe(1);
        // An edited list places the play after the website's scores of its pp (the website's row of
        // this play is not among them), as the rule for a tie says.
        expect(placed(online, true)).toBe(2);
      });
    });

    describe('is a new top play', () => {
      const DAY = 86_400_000;
      const at = (score: ReturnType<typeof sampleScore>, days: number) => ({
        ...score,
        endedAt: 1_700_000_000_000 - days * DAY,
      });
      const withAges = (ownDays: number, othersDays: number) => {
        const input = uploaded(584.4);
        return onlineInput({
          ...input,
          topPlays: input.topPlays!.map((score) =>
            score.beatmapId === 9001 ? at(score, ownDays) : at(score, othersDays),
          ),
        });
      };

      it('when the play is not on the website yet', () => {
        const online = sceneOnline(onlineInput({ pp: 700 }))!;
        expect(online.topPlayIndex).toBe(0);
        expect(online.topPlayIsNew).toBe(true);
      });

      it('when the play is already there and is the newest of the best scores', () => {
        const online = sceneOnline(withAges(1, 30))!;
        expect(online.topPlayIndex).toBe(3);
        expect(online.topPlayIsNew).toBe(true);
      });

      it('not when the play is an older score than another of the best scores', () => {
        const online = sceneOnline(withAges(400, 30))!;
        // It still has its place among the best scores, only it is no new one.
        expect(online.topPlayIndex).toBe(3);
        expect(online.topPlayIsNew).toBe(false);
      });

      it('not without a place among the best scores', () => {
        expect(sceneOnline(onlineInput({ pp: null }))!.topPlayIsNew).toBe(false);
        expect(sceneOnline(onlineInput({ failed: true }))!.topPlayIsNew).toBe(false);
      });
    });

    it('stays at the uploaded score’s row even when a score just below it ties by rounding', () => {
      const input = onlineInput({
        topPlays: [
          sampleScore(600, { beatmapId: 8000 }),
          sampleScore(590, { beatmapId: 8001 }),
          own(584.4),
          sampleScore(584.35, { beatmapId: 8002 }),
        ],
      });
      const online = sceneOnline(input)!;
      expect(online.topPlayIndex).toBe(2);
      expect(online.topPlays.map((score) => score.pp)).toEqual([600, 590, 584.35]);
    });

    it('keeps the place on the leaderboard, without the own score', () => {
      const online = sceneOnline(uploaded(584.4))!;
      expect(online.leaderboardRank).toBe(1);
      expect(online.previousFirst).toBeNull();
    });

    it('is another play when the mods or the client differ, or the website has no pp for it', () => {
      const withMods = (mods: string[]) => {
        const score = own(584.4);
        score.mods = mods.map((acronym) => ({ acronym }));
        return score;
      };
      const input = (score: OsuScore, extra: Change = {}) =>
        onlineInput({
          topPlays: [sampleScore(642, { beatmapId: 8000 }), score],
          ...extra,
        });
      // Within 0.5 pp, but with HD alone on the website and HDDT on this play: not this play, and 584.4
      // is better than 584.3, so it does not enter.
      expect(sceneOnline(input(withMods(['HD'])))!.topPlayIndex).toBeNull();
      expect(sceneOnline(input(withMods(['HD'])))!.topPlays).toHaveLength(2);
      // The same mods, in any order and with or without Classic, are this play.
      const same = sceneOnline(input(withMods(['DT', 'HD', 'CL']), { mods: ['HD', 'DT'] }))!;
      expect(same.topPlayIndex).toBe(1);
      expect(same.topPlays).toHaveLength(1);
      // A stable play is a score with a legacy id; a lazer score is not it.
      const stable = sceneOnline(input(own(584.4), { client: 'stable' }))!;
      expect(stable.topPlayIndex).toBeNull();
      const legacy = own(584.4);
      legacy.legacyScoreId = 5;
      expect(sceneOnline(input(legacy, { client: 'stable' }))!.topPlayIndex).toBe(1);
      expect(sceneOnline(input(legacy))!.topPlayIndex).toBeNull();
      // A score without pp is not taken for one of 0 pp: a play of 0 pp does not replace it.
      const noPp = own(584.4);
      noPp.pp = null;
      const none = sceneOnline(input(noPp, { pp: 0 }))!;
      expect(none.topPlayIndex).toBeNull();
      expect(none.topPlays).toHaveLength(2);
    });

    it('is taken for another play when the pp differs by more than rounding', () => {
      // The website's 586 is better than this play's 584.3: the play does not enter.
      const better = sceneOnline(uploaded(586))!;
      expect(better.topPlayIndex).toBeNull();
      expect(better.topPlays).toHaveLength(4);
      expect(better.totalPpAfter).toBeNull();
      // 580 is worse than this play: replaced as an improved score, the total pp rises.
      const worse = sceneOnline(uploaded(580))!;
      expect(worse.topPlayIndex).toBe(3);
      expect(worse.totalPpAfter!).toBeGreaterThan(SAMPLE_USER.pp!);
    });
  });

  it('keeps the player’s best scores and says no place for a play that does not enter', () => {
    // Not in the top hundred, a loved map, and a failed play: the list is there, from the first.
    const hundred = Array.from({ length: 100 }, (_, i) =>
      sampleScore(700 - i, { beatmapId: 8000 + i }),
    );
    const cases = [
      onlineInput({ topPlays: hundred, pp: 100 }),
      onlineInput({ beatmap: { ...ONLINE_BEATMAP, status: 'loved' } }),
      onlineInput({ failed: true }),
    ];
    for (const input of cases) {
      const online = sceneOnline(input)!;
      expect(online.topPlayIndex).toBeNull();
      expect(online.topPlays).toEqual(input.topPlays);
    }
  });

  it('leaves the total pp unknown when the best scores or the beatmap are not known', () => {
    for (const unknown of [{ topPlays: null }, { beatmap: null }]) {
      const online = sceneOnline(onlineInput(unknown))!;
      expect(online.topPlayIndex).toBeNull();
      expect(online.totalPpAfter).toBeNull();
      expect(online.totalPpBefore).toBe(SAMPLE_USER.pp!);
      // The place on the leaderboard does not depend on them.
      expect(online.leaderboardRank).toBe(1);
    }
    expect(sceneOnline(onlineInput({ topPlays: null }))!.topPlays).toEqual([]);
    // A player without best scores: the play is the first, worth its pp in full.
    const first = sceneOnline(onlineInput({ topPlays: [] }))!;
    expect(first.topPlayIndex).toBe(0);
    expect(first.totalPpAfter).toBeCloseTo(SAMPLE_USER.pp! + 584.3, 6);
  });

  it('does not count a play on a beatmap that gives no pp', () => {
    for (const status of ['loved', 'qualified', 'graveyard'] as const) {
      const online = sceneOnline(onlineInput({ beatmap: { ...ONLINE_BEATMAP, status } }))!;
      expect(online.topPlayIndex, status).toBeNull();
      expect(online.totalPpAfter, status).toBeNull();
    }
    const approved = sceneOnline(
      onlineInput({ beatmap: { ...ONLINE_BEATMAP, status: 'approved' } }),
    );
    expect(approved!.topPlayIndex).toBe(3);
  });

  it('does not count a failed play', () => {
    const online = sceneOnline(onlineInput({ failed: true }))!;
    expect(online.topPlayIndex).toBeNull();
    expect(online.totalPpAfter).toBeNull();
    expect(online.totalPpBefore).toBe(SAMPLE_USER.pp!);
  });
});

/** Widget sources of the sample play. */
function widgetSources(
  change: Partial<Omit<WidgetSources, 'boards'>> & { leaderboard?: LeaderboardSource | null } = {},
): WidgetSources {
  const {
    leaderboard = {
      // The sample play is a stable one: it is ranked against stable's totals.
      scores: [
        sampleScore(571.2, {
          userId: 77,
          username: 'tidepool',
          beatmapId: 9001,
          legacyTotalScore: 900_000,
        }),
      ],
      order: 'pp' as const,
    },
    ...rest
  } = change;
  return {
    client: 'stable',
    mods: [{ acronym: 'HD' }, { acronym: 'DT' }],
    clockRate: 1.5,
    firstObjectTime: 1000,
    lastObjectEnd: 193_600,
    introStart: 0,
    bpm: [{ time: 0, value: 180 }],
    difficulty: {
      starRating: 7.214,
      maxCombo: 1284,
      ssPp: 702.9,
      timedStars: [],
      strains: { sectionMs: 400, startTime: 0, skills: { aim: [1, 2], speed: [2, 1] } },
      calculatorVersion: '2026.718.0',
    },
    performance: {
      points: [],
      finalPp: 584.3,
      fcPp: 617.4,
      ssPp: 702.9,
      calculatorVersion: '2026.718.0',
    },
    boards: () => leaderboard,
    player: SAMPLE_USER,
    playerName: 'Sample Player',
    avatars: [],
    markedFailTime: null,
    sliderBreakTimes: [],
    ...rest,
  };
}

/** The sample play's best scores on other beatmaps. */
const TOP_PLAYS = [642, 611, 598, 571].map((pp, i) => sampleScore(pp, { beatmapId: 8000 + i }));

function dataInput(
  widgets: WidgetSources,
  failed = false,
  website: Pick<SceneDataInput, 'onlineBeatmap' | 'topPlays'> = {
    onlineBeatmap: ONLINE_BEATMAP,
    topPlays: TOP_PLAYS,
  },
): SceneDataInput {
  const data = sampleSceneData({ online: false, failed });
  const { pp, fcPp, ssPp, calculator, failed: markedFailed, ...play } = data.play;
  void [pp, fcPp, ssPp, calculator, markedFailed];
  const { stars, maxCombo, strains, online, ...beatmap } = data.beatmap;
  void [stars, maxCombo, strains, online];
  return {
    widgets,
    board: widgets.boards(DEFAULT_BOARD_QUERY),
    play,
    beatmap,
    playedAt: SAMPLE_PLAYED_AT,
    pictures: [],
    ...website,
  };
}

describe('buildSceneData', () => {
  it('takes the pp, stars and online parts from the widgets’ sources', async () => {
    const data = await buildSceneData(dataInput(widgetSources()));
    expect(data.player).toEqual({
      name: 'Sample Player',
      playedAt: SAMPLE_PLAYED_AT,
      online: SAMPLE_USER,
    });
    expect(data.beatmap.stars).toBe(7.214);
    expect(data.beatmap.maxCombo).toBe(1284);
    expect(data.beatmap.strains?.skills.aim).toEqual([1, 2]);
    expect(data.play).toMatchObject({
      pp: 584.3,
      fcPp: 617.4,
      ssPp: 702.9,
      calculator: '2026.718.0',
      grade: 'SH',
    });
    expect(data.online?.leaderboardRank).toBe(1);
    expect(data.online?.previousFirst).toBeNull();
    expect(data.online?.totalPpBefore).toBe(SAMPLE_USER.pp!);
  });

  it('takes the website’s beatmap and the best scores from the caller', async () => {
    const data = await buildSceneData(dataInput(widgetSources()));
    expect(data.beatmap.online).toEqual(ONLINE_BEATMAP);
    expect(data.online?.topPlays).toEqual(TOP_PLAYS);
    expect(data.online?.topPlayIndex).toBe(3);
    expect(data.online?.totalPpAfter).not.toBeNull();
    // A best score on this beatmap is matched by the website beatmap's id, not the leaderboard's.
    const same = sampleScore(600, { beatmapId: ONLINE_BEATMAP.beatmapId });
    const elsewhere = widgetSources({
      leaderboard: { scores: [sampleScore(571.2, { userId: 77, beatmapId: 1 })], order: 'pp' },
    });
    const replaced = await buildSceneData(
      dataInput(elsewhere, false, { onlineBeatmap: ONLINE_BEATMAP, topPlays: [same] }),
    );
    expect(replaced.online?.topPlayIndex).toBeNull();
    expect(replaced.online?.totalPpAfter).toBeNull();
  });

  it('reads whether the leaderboard came back full from the limits it was kept with', async () => {
    // A job kept while the application asked for 50 scores: 50 listed, the last one its limit.
    // All of them are above the play's score, so the play is below the whole list.
    const scores = Array.from({ length: 50 }, (_, i) =>
      sampleScore(900 - i, { userId: 100 + i, beatmapId: 9001, legacyTotalScore: 90_000_000 - i }),
    );
    const limited = widgetSources({
      leaderboard: { scores, limits: [scores[49]!], order: 'pp' },
    });
    expect((await buildSceneData(dataInput(limited))).online?.leaderboardRank).toBeNull();
    // The same scores that the website had no more of: the whole leaderboard, the play 51st.
    const whole = widgetSources({ leaderboard: { scores, order: 'pp' } });
    expect((await buildSceneData(dataInput(whole))).online?.leaderboardRank).toBe(51);
    const short = widgetSources({ leaderboard: { scores: scores.slice(0, 40), order: 'pp' } });
    expect((await buildSceneData(dataInput(short))).online?.leaderboardRank).toBe(41);
  });

  it('places the play with an empty or missing leaderboard', async () => {
    const empty = await buildSceneData(
      dataInput(widgetSources({ leaderboard: { scores: [], order: 'pp' } })),
    );
    expect(empty.online?.leaderboardRank).toBe(1);
    expect(empty.online?.previousFirst).toBeNull();
    expect(empty.online?.totalPpAfter).not.toBeNull();
    const missing = await buildSceneData(dataInput(widgetSources({ leaderboard: null })));
    expect(missing.online?.leaderboardRank).toBeNull();
    expect(missing.online?.topPlayIndex).toBe(3);
    expect(missing.online?.totalPpAfter).not.toBeNull();
  });

  it('has no pp, F and no place for a failed play', async () => {
    const data = await buildSceneData(dataInput(widgetSources({ markedFailTime: 135_820 }), true));
    expect(data.play.grade).toBe('F');
    expect(data.play.pp).toBeNull();
    expect(data.play.fcPp).toBeNull();
    expect(data.play.ssPp).toBe(702.9);
    expect(data.online?.leaderboardRank).toBeNull();
    expect(data.play.failed).toEqual({ atMs: 89_880, fraction: 0.7 });
  });

  it('is just as failed when the play was marked failed and went on', async () => {
    // Health ran out, and the play was not stopped: only the marking matters here.
    const widgets = widgetSources({ markedFailTime: 135_820 });
    const data = await buildSceneData(dataInput(widgets, true));
    expect(data.play.grade).toBe('F');
    expect(data.play.pp).toBeNull();
    expect(data.online?.leaderboardRank).toBeNull();
    expect(data.play.failed).toEqual({ atMs: 89_880, fraction: 0.7 });
    // A play not marked failed has no fail, whatever else the sources say.
    const passed = await buildSceneData(dataInput(widgetSources()));
    expect(passed.play.failed).toBeNull();
    expect(passed.play.pp).not.toBeNull();
  });

  it('leaves the total pp unknown without the best scores', async () => {
    const data = await buildSceneData(
      dataInput(widgetSources(), false, { onlineBeatmap: ONLINE_BEATMAP, topPlays: null }),
    );
    expect(data.online?.leaderboardRank).toBe(1);
    expect(data.online?.topPlays).toEqual([]);
    expect(data.online?.topPlayIndex).toBeNull();
    expect(data.online?.totalPpAfter).toBeNull();
  });

  it('works without the helper or the API', async () => {
    const data = await buildSceneData(
      dataInput(
        widgetSources({ difficulty: null, performance: null, leaderboard: null, player: null }),
        false,
        { onlineBeatmap: null, topPlays: null },
      ),
    );
    expect(data.online).toBeNull();
    expect(data.player.online).toBeNull();
    expect(data.beatmap.online).toBeNull();
    expect(data.beatmap.stars).toBeNull();
    expect(data.play.pp).toBeNull();
    expect(data.play.calculator).toBeNull();
  });
});

describe('scenePlayOf', () => {
  it('gives the play’s pp, or none and a failure for a play marked failed', () => {
    expect(scenePlayOf(widgetSources())).toMatchObject({ pp: 584.3, failed: false });
    expect(scenePlayOf(widgetSources({ markedFailTime: 135_820 }))).toMatchObject({
      pp: null,
      failed: true,
    });
    // A play whose pp is not worked out (no calculator) has none, and has not failed.
    expect(scenePlayOf(widgetSources({ performance: null }))).toMatchObject({
      pp: null,
      failed: false,
    });
  });

  it('is what the scene data is built from', async () => {
    const widgets = widgetSources();
    const data = await buildSceneData(dataInput(widgets));
    expect(data.play.pp).toBe(scenePlayOf(widgets).pp);
    expect(data.pictures).toEqual({});
    const withPictures = await buildSceneData({
      ...dataInput(widgets),
      pictures: [{ url: 'https://assets.ppy.sh/profile-badges/a.png', sha256: 'a'.repeat(64) }],
    });
    expect(withPictures.pictures).toEqual({
      'https://assets.ppy.sh/profile-badges/a.png': 'a'.repeat(64),
    });
  });
});

describe('the play’s own uploaded score on the leaderboard', () => {
  const MODS = ['HD', 'DT'];
  /** A rival above and below, and the player's own uploaded score of `pp` among them. */
  const board = (ownPp: number): OsuScore[] => [
    sampleScore(700, { userId: 1, username: 'above', beatmapId: 9001 }),
    sampleScore(ownPp, { beatmapId: 9001 }),
    sampleScore(500, { userId: 2, username: 'below', beatmapId: 9001 }),
  ];
  const identity = (pp: number | null, score: number | null = null): PlayIdentity => ({
    userId: SAMPLE_USER.userId,
    pp,
    score,
    mods: MODS,
    client: 'lazer',
  });

  /** The place the card, the thumbnail's data and the leaderboard element give a replay of `pp`. */
  function places(ownPp: number, pp: number, scores = board(ownPp), mods = MODS) {
    const source = leaderboardSource(scores, 'pp', {
      client: 'lazer',
      hasPp: true,
      uploaded: { ...identity(pp), mods },
    })!;
    const card = sceneOnline(
      onlineInput({
        leaderboard: source.scores,
        leaderboardOrder: 'pp',
        pp,
        score: 1,
        client: 'lazer',
        mods,
      }),
    )!.leaderboardRank;
    const sources = widgetSources({
      client: 'lazer',
      leaderboard: source,
      player: SAMPLE_USER,
      mods: mods.map((acronym) => ({ acronym })),
      performance: {
        points: [{ time: 0, starRating: 7, pp, fcPp: pp }],
        finalPp: pp,
        fcPp: pp,
        ssPp: pp,
        calculatorVersion: 'x',
      },
    });
    const live = {
      score: 1,
      accuracy: 1,
      combo: 1,
      maxCombo: 1,
      misses: 0,
      health: 1,
      grade: 'S' as const,
    };
    const element = widgetFrameAt(sources, live, 10).board(DEFAULT_BOARD_QUERY)!;
    return { card, element: element.liveRank, rows: element.rows.map((row) => row.username) };
  }

  it('is not counted twice: the replay takes the place of the uploaded score, card and element alike', () => {
    // The uploaded score is second (above 700, below 500). The replay's pp is the same, a little
    // lower or a little higher (the calculator and the website differ in the decimals).
    for (const [own, replay] of [
      [584.3, 584.3],
      [584.4, 584.3],
      [584.3, 584.6],
    ] as const) {
      const found = places(own, replay);
      expect(found.card, `${own} ${replay}`).toBe(2);
      expect(found.element, `${own} ${replay}`).toBe(2);
      expect(found.rows.filter((name) => name === SAMPLE_USER.username)).toHaveLength(1);
    }
  });

  it('is #1 for the replay of the player’s own first place, on the card and in the element', () => {
    const first = [sampleScore(900, { beatmapId: 9001 }), ...board(500).slice(0, 1)];
    const found = places(900, 900, first);
    expect(found.card).toBe(1);
    expect(found.element).toBe(1);
  });

  it('keeps the earlier score for a different play of the same player', () => {
    // A newer play with another pp, or other mods: the old score is another play.
    const newer = places(584.3, 590);
    expect(newer.rows.filter((name) => name === SAMPLE_USER.username)).toHaveLength(2);
    expect(newer.card).toBe(newer.element);
    const otherMods = places(584.3, 584.3, board(584.3), ['HD']);
    expect(otherMods.rows.filter((name) => name === SAMPLE_USER.username)).toHaveLength(2);
    expect(otherMods.card).toBe(otherMods.element);
  });

  it('is told by the total score where there is no pp to compare, on any board ranked by score', () => {
    const noPp = (total: number, own = 9_000_000): OsuScore[] => [
      {
        ...sampleScore(0, { userId: 1, username: 'above', beatmapId: 9001 }),
        pp: null,
        totalScore: 12_000_000,
      },
      { ...sampleScore(0, { beatmapId: 9001 }), pp: null, totalScore: own },
      {
        ...sampleScore(0, { userId: 2, username: 'below', beatmapId: 9001 }),
        pp: null,
        totalScore: total,
      },
    ];
    const kept = (play: PlayIdentity, scores: OsuScore[]) =>
      leaderboardSource(scores, 'score', {
        client: 'lazer',
        hasPp: false,
        uploaded: play,
      })!.scores.map((score) => score.user.username);
    // A loved or unranked-mods score has no pp on either side: the same total is the same play.
    expect(kept(identity(null, 9_000_000), noPp(5_000_000))).toEqual(['above', 'below']);
    // Another total is another play of the same player, which keeps its row.
    expect(kept(identity(null, 9_000_001), noPp(5_000_000))).toHaveLength(3);
    // No total known either: it cannot be told.
    expect(kept(identity(null, null), noPp(5_000_000))).toHaveLength(3);
    // A pp on the play but none on the website's score falls back to the total as well.
    expect(kept(identity(584.3, 9_000_000), noPp(5_000_000))).toHaveLength(2);
    // The same on the card: the place is among the scores that are left.
    const left = leaderboardSource(noPp(5_000_000), 'score', {
      client: 'lazer',
      hasPp: false,
      uploaded: identity(null, 9_000_000),
    })!;
    expect(
      sceneOnline(
        onlineInput({ leaderboard: left.scores, pp: null, score: 9_000_000, client: 'lazer' }),
      )!.leaderboardRank,
    ).toBe(2);
  });

  describe('on a board that came back full', () => {
    // 100 scores of other players, the best first, and the player's own as the last of them.
    const full = (ownPp: number): OsuScore[] => [
      ...Array.from({ length: LEADERBOARD_SIZE - 1 }, (_, i) =>
        sampleScore(900 - i, { userId: 100 + i, username: `rival ${i}`, beatmapId: 9001 }),
      ),
      sampleScore(ownPp, { beatmapId: 9001 }),
    ];
    const replay = (scores: OsuScore[], pp: number, uploaded: boolean) => {
      const last = scores.at(-1)!;
      const source = leaderboardSource(
        scores,
        'pp',
        {
          client: 'lazer',
          hasPp: true,
          ...(uploaded ? { uploaded: identity(pp) } : {}),
          // The website's request came back full: its last score is the board's limit.
        },
        '',
        [last],
      )!;
      const card = sceneOnline(
        onlineInput({
          leaderboard: source.scores,
          leaderboardLimits: source.limits ?? [],
          leaderboardOrder: 'pp',
          ...(source.knownFrom === undefined ? {} : { leaderboardKnownFrom: source.knownFrom }),
          pp,
          score: 1,
          client: 'lazer',
        }),
      )!.leaderboardRank;
      const sources = widgetSources({
        client: 'lazer',
        leaderboard: source,
        player: SAMPLE_USER,
        performance: {
          points: [{ time: 0, starRating: 7, pp, fcPp: pp }],
          finalPp: pp,
          fcPp: pp,
          ssPp: pp,
          calculatorVersion: 'x',
        },
      });
      const live = {
        score: 1,
        accuracy: 1,
        combo: 1,
        maxCombo: 1,
        misses: 0,
        health: 1,
        grade: 'S' as const,
      };
      return {
        card,
        element: widgetFrameAt(sources, live, 10).board(DEFAULT_BOARD_QUERY)!.liveRank,
      };
    };

    it('gives the replay of the last listed score that last place, on the card and in the element', () => {
      for (const pp of [500, 500.3, 499.8]) {
        const found = replay(full(500), pp, true);
        expect(found.card, String(pp)).toBe(LEADERBOARD_SIZE);
        expect(found.element, String(pp)).toBe(LEADERBOARD_SIZE);
      }
    });

    it('leaves a play below the whole full board without a place, as it was', () => {
      const found = replay(full(500), 100, true);
      expect(found.card).toBeNull();
      expect(found.element).toBeNull();
      // The same board with no score of the play on it: a play of the last score's pp is unknown.
      const rivals = full(500).map((score, i) =>
        i === LEADERBOARD_SIZE - 1 ? { ...score, user: { ...score.user, userId: 5 } } : score,
      );
      const kept = replay(rivals, 500, true);
      expect(kept.card).toBeNull();
      expect(kept.element).toBeNull();
    });
  });

  it('allows the pp of the website and the calculator to differ by a share of the pp', () => {
    const kept = (ownPp: number, pp: number) =>
      leaderboardSource([sampleScore(ownPp, { beatmapId: 9001 })], 'pp', {
        client: 'lazer',
        hasPp: true,
        uploaded: identity(pp),
      })!.scores.length;
    // A play of 100 pp: half a pp. One of 1,000 pp: two.
    expect(kept(100, 100.4)).toBe(0);
    expect(kept(100, 100.6)).toBe(1);
    expect(kept(1000, 1001.5)).toBe(0);
    expect(kept(1000, 1002.5)).toBe(1);
  });

  it('cannot be told without a pp, a player or for a failed play: the board is kept as it is', () => {
    const keep = (identityOf: PlayIdentity) =>
      leaderboardSource(board(584.3), 'score', {
        client: 'lazer',
        hasPp: false,
        uploaded: identityOf,
      })!.scores;
    expect(keep(identity(null))).toHaveLength(3);
    expect(keep({ ...identity(584.3), userId: null })).toHaveLength(3);
    expect(keep(identity(584.3))).toHaveLength(2);
  });
});

describe('the zone of the play’s date in the scene data', () => {
  it('is the one the input names, so that the cards write the job’s date', async () => {
    const late = Date.UTC(2026, 9, 31, 23, 30);
    const date = async (utcOffset?: number | null) => {
      const input = dataInput(widgetSources());
      const data = await buildSceneData({
        ...input,
        playedAt: late,
        ...(utcOffset === undefined ? {} : { utcOffset }),
      });
      return { data, text: sceneText(data, 'player.playedAt') };
    };
    expect((await date(540)).text).toBe('2026-11-01');
    expect((await date(0)).text).toBe('2026-10-31');
    expect((await date(-300)).text).toBe('2026-10-31');
    expect((await date(540)).data.player.utcOffset).toBe(540);
    // Without one it is this computer's date, as before.
    expect((await date()).data.player.utcOffset).toBeUndefined();
  });
});
