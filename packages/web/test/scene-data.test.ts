/**
 * A play's scene data built from the widgets' sources, and its online part: the place on the
 * beatmap's leaderboard, the best scores with this play inserted, and the total pp.
 */
import { describe, expect, it } from 'vitest';
import type { OsuScore, WidgetSources } from '@ord/core';
import { buildSceneData, scenePlayOf } from '../src/scenes/build-scene-data.ts';
import type { SceneDataInput } from '../src/scenes/build-scene-data.ts';
import { LEADERBOARD_SIZE } from '@ord/core';
import { sceneOnline, weightedPp } from '../src/scenes/scene-online.ts';
import type { SceneOnlineInput } from '../src/scenes/scene-online.ts';
import {
  SAMPLE_PLAYED_AT,
  SAMPLE_USER,
  sampleScore,
  sampleSceneData,
} from '../../../test-support/scene-data.ts';

/** The website's beatmap of the sample play. */
const ONLINE_BEATMAP = sampleSceneData({ online: true, failed: false }).beatmap.online!;

/** The online input of the sample play, changed by `overrides`. */
function onlineInput(overrides: Partial<SceneOnlineInput> = {}): SceneOnlineInput {
  return {
    player: SAMPLE_USER,
    leaderboard: [
      sampleScore(571.2, { userId: 77, username: 'tidepool', beatmapId: 9001 }),
      sampleScore(560, { userId: 78, username: 'harbour', beatmapId: 9001 }),
    ],
    leaderboardLimits: [],
    topPlays: [642, 611, 598, 571].map((pp, i) => sampleScore(pp, { beatmapId: 8000 + i })),
    beatmap: ONLINE_BEATMAP,
    pp: 584.3,
    failed: false,
    // The mods the sample scores have.
    mods: ['HD', 'DT'],
    client: 'lazer',
    ...overrides,
  };
}

describe('sceneOnline', () => {
  it('has nothing without the API', () => {
    expect(sceneOnline(onlineInput({ player: null, leaderboard: null }))).toBeNull();
  });

  it('places the play on the leaderboard by pp, naming who was first', () => {
    const online = sceneOnline(onlineInput())!;
    expect(online.leaderboardRank).toBe(1);
    expect(online.previousFirst?.user.username).toBe('tidepool');
    const second = sceneOnline(onlineInput({ pp: 565 }))!;
    expect(second.leaderboardRank).toBe(2);
    expect(second.previousFirst).toBeNull();
    // The player's own score is not counted against the play.
    const own = sceneOnline(
      onlineInput({
        leaderboard: [sampleScore(700, { beatmapId: 9001 }), ...onlineInput().leaderboard!],
      }),
    )!;
    expect(own.leaderboardRank).toBe(1);
    // Below a leaderboard that came back full the play does not place.
    const full = Array.from({ length: LEADERBOARD_SIZE }, (_, i) =>
      sampleScore(900 - i, { userId: 100 + i, beatmapId: 9001 }),
    );
    const last = full[full.length - 1]!;
    const placed = (leaderboard: OsuScore[], limits: OsuScore[], pp: number) =>
      sceneOnline(onlineInput({ leaderboard, leaderboardLimits: limits, pp }))!.leaderboardRank;
    expect(placed(full, [last], 100)).toBeNull();
    // A full leaderboard that lists the player's own score is still full.
    const withOwn = [...full.slice(0, LEADERBOARD_SIZE - 1), sampleScore(150, { beatmapId: 9001 })];
    expect(placed(withOwn, [withOwn.at(-1)!], 100)).toBeNull();
    expect(placed(withOwn, [withOwn.at(-1)!], 200)).toBe(LEADERBOARD_SIZE);
    // Above the last score the place is known, and below a short leaderboard too.
    expect(placed(full, [last], 1000)).toBe(1);
    expect(placed(full.slice(0, 10), [], 100)).toBe(11);
    // A job made when the application asked for 50 scores lists 50: it came back full for that
    // request, so the place below it stays unknown whatever number is asked for now.
    const fifty = full.slice(0, 50);
    expect(placed(fifty, [fifty[49]!], 100)).toBeNull();
    expect(placed(fifty, [fifty[49]!], 880)).toBe(22);
    // 50 scores that came back short (fewer were asked for) are the whole leaderboard.
    expect(placed(fifty, [], 100)).toBe(51);
    // Nor does a play without a player (Auto, or no layout preset).
    expect(sceneOnline(onlineInput({ player: null }))!.leaderboardRank).toBeNull();
    // A failed play, or one without pp, does not place.
    expect(sceneOnline(onlineInput({ failed: true }))!.leaderboardRank).toBeNull();
    expect(sceneOnline(onlineInput({ pp: null }))!.leaderboardRank).toBeNull();
  });

  it('inserts the play among the best scores and works out the total pp', () => {
    const input = onlineInput();
    const online = sceneOnline(input)!;
    expect(online.topPlayIndex).toBe(3);
    expect(online.totalPpBefore).toBe(SAMPLE_USER.pp);
    // 642 + 611 × 0.95 + 598 × 0.95² + 584.3 × 0.95³ + 571 × 0.95⁴, less the old sum.
    const after = 642 + 611 * 0.95 + 598 * 0.95 ** 2 + 584.3 * 0.95 ** 3 + 571 * 0.95 ** 4;
    const old = 642 + 611 * 0.95 + 598 * 0.95 ** 2 + 571 * 0.95 ** 3;
    expect(online.totalPpAfter).toBeCloseTo(SAMPLE_USER.pp - old + after, 6);
    expect(weightedPp(input.topPlays!)).toBeCloseTo(old, 9);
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
      SAMPLE_USER.pp - (650 + 500 * 0.95) + (650 + 584.3 * 0.95),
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
      expect(online.totalPpBefore).toBe(SAMPLE_USER.pp);
      expect(online.totalPpAfter).toBe(SAMPLE_USER.pp);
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

    it('keeps the place on the leaderboard and who was first before, without the own score', () => {
      const online = sceneOnline(uploaded(584.4))!;
      expect(online.leaderboardRank).toBe(1);
      expect(online.previousFirst?.user.username).toBe('tidepool');
    });

    it('is another play when the mods or the client differ, or the website has no pp for it', () => {
      const withMods = (mods: string[]) => {
        const score = own(584.4);
        score.mods = mods.map((acronym) => ({ acronym }));
        return score;
      };
      const input = (score: OsuScore, extra: Partial<SceneOnlineInput> = {}) =>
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
      expect(worse.totalPpAfter!).toBeGreaterThan(SAMPLE_USER.pp);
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
      expect(online.totalPpBefore).toBe(SAMPLE_USER.pp);
      // The place on the leaderboard does not depend on them.
      expect(online.leaderboardRank).toBe(1);
    }
    expect(sceneOnline(onlineInput({ topPlays: null }))!.topPlays).toEqual([]);
    // A player without best scores: the play is the first, worth its pp in full.
    const first = sceneOnline(onlineInput({ topPlays: [] }))!;
    expect(first.topPlayIndex).toBe(0);
    expect(first.totalPpAfter).toBeCloseTo(SAMPLE_USER.pp + 584.3, 6);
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
    expect(online.totalPpBefore).toBe(SAMPLE_USER.pp);
  });
});

/** Widget sources of the sample play. */
function widgetSources(overrides: Partial<WidgetSources> = {}): WidgetSources {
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
    leaderboard: {
      scores: [sampleScore(571.2, { userId: 77, username: 'tidepool', beatmapId: 9001 })],
      order: 'pp',
    },
    player: SAMPLE_USER,
    playerName: 'Sample Player',
    avatars: [],
    markedFailTime: null,
    sliderBreaks: 0,
    ...overrides,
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
    expect(data.online?.previousFirst?.user.username).toBe('tidepool');
    expect(data.online?.totalPpBefore).toBe(SAMPLE_USER.pp);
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
    const scores = Array.from({ length: 50 }, (_, i) =>
      sampleScore(900 - i, { userId: 100 + i, beatmapId: 9001 }),
    );
    const limited = widgetSources({
      leaderboard: { scores, limits: [scores[49]!], order: 'pp' },
    });
    expect((await buildSceneData(dataInput(limited))).online?.leaderboardRank).toBeNull();
    // The same 50 that the website had no more of: the whole leaderboard.
    const whole = widgetSources({ leaderboard: { scores, order: 'pp' } });
    expect((await buildSceneData(dataInput(whole))).online?.leaderboardRank).toBe(51);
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
