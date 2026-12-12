/**
 * A play's scene data built from the widgets' sources, and the play's own uploaded score on the
 * leaderboard (the online part itself is tested in core).
 */
import { describe, expect, it } from 'vitest';
import type { LeaderboardSource, OsuScore, PlayIdentity, WidgetSources } from '@ord/core';
import { buildSceneData, scenePlayOf } from '../src/scenes/build-scene-data.ts';
import type { SceneDataInput } from '../src/scenes/build-scene-data.ts';
import {
  DEFAULT_BOARD_QUERY,
  LEADERBOARD_SIZE,
  sceneOnline,
  sceneText,
  widgetFrameAt,
} from '@ord/core';
import { leaderboardSource } from '../src/playback/board-pool.ts';
import {
  SAMPLE_PLAYED_AT,
  SAMPLE_USER,
  sampleScore,
  sampleSceneData,
} from '../../../test-support/scene-data.ts';
import { ONLINE_BEATMAP, onlineInput } from '../../../test-support/scene-online-input.ts';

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

describe('a play whose player the website did not give', () => {
  // A leaderboard and the beatmap's page that the website did give, and no player: Auto, or a
  // replay whose player was renamed or restricted.
  const withoutPlayer = (name: string) =>
    widgetSources({ player: null, playerName: name });

  it('has no online part, but keeps the beatmap’s own website data', async () => {
    for (const name of ['Auto', 'renamed']) {
      const widgets = withoutPlayer(name);
      expect(widgets.boards(DEFAULT_BOARD_QUERY)?.scores.length, name).toBeGreaterThan(0);
      const data = await buildSceneData(dataInput(widgets));
      expect(data.online, name).toBeNull();
      expect(data.player.online, name).toBeNull();
      expect(data.beatmap.online, name).toEqual(ONLINE_BEATMAP);
      expect(sceneText(data, 'beatmap.status'), name).toBe('Ranked');
    }
  });

  it('is still a play with an online part where the website gave the player, board or not', async () => {
    const known = await buildSceneData(dataInput(widgetSources()));
    expect(known.online).not.toBeNull();
    const noBoard = await buildSceneData(dataInput(widgetSources({ leaderboard: null })));
    expect(noBoard.online).not.toBeNull();
  });

  it('is not made without a player, whatever the leaderboard', () => {
    const known = sceneOnline(onlineInput())!;
    expect(known.leaderboardRank).not.toBeNull();
    expect(sceneOnline(onlineInput({ player: null }))).toBeNull();
    expect(sceneOnline(onlineInput({ player: null, leaderboard: null }))).toBeNull();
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
