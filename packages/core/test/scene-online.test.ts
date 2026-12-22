/**
 * The online part of a play's scene data: the place on the beatmap's leaderboard, the best scores
 * with this play inserted, and the total pp.
 */
import { describe, expect, it } from 'vitest';
import type { OsuScore } from '../src/api-osu.ts';
import { LEADERBOARD_SIZE } from '../src/api-osu.ts';
import { playerValues } from '../src/scenes/player-values.ts';
import { shownTopPlays, shownTopPlaysFrom } from '../src/scenes/top-plays-shown.ts';
import { sceneOnline } from '../src/scenes/scene-online.ts';
import { SAMPLE_USER, sampleSceneData, sampleScore } from '../../../test-support/scene-data.ts';
import { ONLINE_BEATMAP, onlineInput } from '../../../test-support/scene-online-input.ts';
import type { OnlineChange as Change } from '../../../test-support/scene-online-input.ts';

describe('sceneOnline', () => {
  it('has nothing without the API', () => {
    expect(sceneOnline(onlineInput({ player: null, leaderboard: null }))).toBeNull();
  });

  it('has nothing without a player, though the website gave a leaderboard and the beatmap', () => {
    // Auto, or a player the website does not have: no place, no best scores and no total to tell.
    const input = onlineInput({ player: null });
    expect(input.board).not.toBeNull();
    expect(input.beatmap).not.toBeNull();
    expect(sceneOnline(input)).toBeNull();
    // The same play with its player has a place.
    expect(sceneOnline(onlineInput())!.leaderboardRank).not.toBeNull();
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
      // Without a player there is no online part at all, whatever the leaderboard.
      expect(sceneOnline(onlineInput({ player: null }))).toBeNull();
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

    describe('is not listed while it is being played', () => {
      const listed = (input: Parameters<typeof sceneOnline>[0], unfinished: boolean) => {
        const data = sampleSceneData({ online: true, failed: false });
        const moment = { ...data, online: sceneOnline(input) };
        const shown = shownTopPlays(unfinished ? { ...moment, unfinished } : moment);
        return { pps: shown.rows.map((row) => row.pp), index: shown.index };
      };
      const total = 987_654;
      const input = (pp: number | null, change: Parameters<typeof sampleScore>[1] = {}) =>
        onlineInput({
          pp,
          score: total,
          topPlays: [
            sampleScore(642, { beatmapId: 8000 }),
            sampleScore(590, { beatmapId: 9001, totalScore: total, ...change }),
            sampleScore(571, { beatmapId: 8001 }),
          ],
        });

      it('when its pp is not known here', () => {
        expect(listed(input(null), true)).toEqual({ pps: [642, 571], index: null });
        expect(listed(input(null), false)).toEqual({ pps: [642, 590, 571], index: null });
      });

      it('when the website’s pp is higher than the one worked out here', () => {
        expect(listed(input(580), true)).toEqual({ pps: [642, 571], index: null });
        expect(listed(input(580), false)).toEqual({ pps: [642, 590, 571], index: null });
      });

      it('when the website’s pp is lower than the one worked out here', () => {
        expect(listed(input(600), true)).toEqual({ pps: [642, 571], index: null });
        expect(listed(input(600), false)).toEqual({ pps: [642, 571], index: 1 });
      });

      it('but another score of the beatmap is: of another total, or with other mods', () => {
        for (const pp of [null, 580, 600]) {
          const otherTotal = input(pp, { totalScore: total - 1 });
          const otherMods = { ...input(pp), mods: ['HD'] };
          for (const other of [otherTotal, otherMods]) {
            expect(listed(other, true).pps, String(pp)).toEqual([642, 590, 571]);
          }
        }
      });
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

      it('names the score it replaces, but not when that is the play itself', () => {
        const [best, old] = [
          sampleScore(400, { beatmapId: 8000 }),
          sampleScore(200, { beatmapId: ONLINE_BEATMAP.beatmapId }),
        ];
        const online = sceneOnline(onlineInput({ pp: 300, topPlays: [best, old] }))!;
        expect(online.topPlays).toEqual([best]);
        expect(online.replaced).toEqual({ score: old, at: 1 });
        expect(sceneOnline(among(300.45))!.replaced).toBeUndefined();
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
