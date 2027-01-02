/**
 * The boards a playback asks the website for when it starts (`feedWidgets`): a card known to draw
 * no place (its best scores off, an Auto play, a failed play) is not asked for, and one that draws
 * its place is, as before. The boards of the clips that need one whatever the cards draw come
 * first and the cards' after the play's data is there to judge them; what cannot be judged is
 * asked for. Each card is judged from its own look alone.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BUILTIN_STYLES,
  SAMPLE_SCENE_DATA,
  createRules,
  parseBeatmap,
  processBeatmap,
} from '@ord/core';
import type {
  CardPlaceJudge,
  IpcChannel,
  IpcRequest,
  IpcResult,
  OrdBridge,
  Replay,
  SceneData,
} from '@ord/core';
import type { EditContext, EditTimeline } from '@ord/core/edit';
import { replyOn } from '../../../test-support/website-answer.ts';
import { osuFile } from '../../../test-support/osu-file.ts';
import { SAMPLE_USER } from '../../../test-support/scene-data.ts';
import type { PlayData } from '../src/playback/load.ts';
import { projectBoards } from '../src/playback/project-boards.ts';
import type { ProjectBoards } from '../src/playback/project-boards.ts';
import { clipBoards } from './clip-boards.ts';
import { feedWidgets } from '../src/playback/feed-widgets.ts';
import { WidgetFeed } from '../src/playback/widget-sources.ts';
import { cardPlaceJudge } from '../src/scenes/card-places.ts';
import { clipsOf, contextFor, pairOf, run } from './clip-independence-pairs.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';
import { until } from '../../../test-support/timing.ts';

const MD5 = 'abcdef0123456789'.repeat(2);
const CTX: EditContext = contextFor(BUILTIN_STYLES, FACTS);
const ONLINE: SceneData = SAMPLE_SCENE_DATA;
const AUTO: SceneData = { ...ONLINE, play: { ...ONLINE.play, auto: true } };
const FAILED: SceneData = {
  ...ONLINE,
  play: { ...ONLINE.play, grade: 'F', pp: null, failed: { atMs: 58_000, fraction: 0.45 } },
  online: { ...ONLINE.online!, topPlayIndex: null },
};

/**
 * A bridge with the website's answers for a play; it keeps the mods of every leaderboard asked
 * for (each as the acronyms written together, none for the global board).
 */
function bridge() {
  const asked: string[] = [];
  const calls = new Map<string, number>();
  const answers: Partial<Record<IpcChannel, (request: never) => unknown>> = {
    'osuApi.status': () => ({ state: 'connected' }),
    'osuApi.beatmap': () => ({ beatmapId: 9001, beatmapsetId: 3001, status: 'ranked' }),
    'osuApi.leaderboard': (request: { mods: string[] }) => {
      asked.push(request.mods.join(''));
      return { beatmapId: 9001, mods: request.mods, scores: [], fetchedAt: 0 };
    },
    'osuApi.user': () => SAMPLE_USER,
    'osuApi.userBest': () => [],
    'osuApi.pictures': () => [],
    'library.listSkins': () => [],
    'library.listBeatmapSets': () => [
      { id: 'imported:set', difficulties: [{ filename: 'a.osu', md5: MD5 }] },
    ],
  };
  const ord: Pick<OrdBridge, 'invoke'> = {
    invoke: async <C extends IpcChannel>(channel: C, request: IpcRequest<C>) => {
      calls.set(channel, (calls.get(channel) ?? 0) + 1);
      const answer = answers[channel];
      if (answer === undefined) {
        return { ok: false, error: { code: 'INTERNAL', message: 'not here' } } as IpcResult<never>;
      }
      return { ok: true, value: replyOn(channel, answer(request as never)) } as IpcResult<never>;
    },
  };
  return { ord, asked, calls };
}

/**
 * A time line of a leaderboard (the global board) and two results cards A and B, each asking for a
 * board of its own: A for the scores with HR, B for those with DT. `bestScoresOff` turns off the
 * best scores of the cards it names, which then draw no place.
 */
function project(bestScoresOff: readonly ('a' | 'b')[] = []): {
  timeline: EditTimeline;
  a: string;
  b: string;
} {
  const pair = pairOf(newTimeline(), CTX, 'scene:results', null);
  const [a, b] = [pair.a.id, pair.b.id];
  const edit = (timeline: EditTimeline, id: string, key: string, value: boolean | string) =>
    run(timeline, { op: 'setLook', clips: [id], option: { key, value } }, CTX);
  let { timeline } = pair;
  for (const [id, combos] of [
    [a, 'HR'],
    [b, 'DT'],
  ] as const) {
    timeline = edit(edit(timeline, id, 'modsMode', 'custom'), id, 'modsCombos', combos);
  }
  for (const off of bestScoresOff)
    timeline = edit(timeline, off === 'a' ? a : b, 'topPlays', false);
  // The cards and the leaderboard only: the other elements of the default look ask for boards too.
  const kept = clipsOf(timeline).filter(
    (clip) =>
      clip.id === a || clip.id === b || (clip.kind === 'element' && clip.type === 'leaderboard'),
  );
  return {
    timeline: {
      ...timeline,
      groups: [],
      links: [],
      video: timeline.video
        .filter((track) => track.clips.some((clip) => kept.some((keep) => keep.id === clip.id)))
        .map((track) => ({ ...track, group: null })),
    },
    a,
    b,
  };
}

/** What a playback of a project asked the website for. */
interface Asked {
  /** The leaderboard filters, one name for each (a filter with HD is asked with and without it, and NC counts as DT). */
  filters: string[];
  /** How many requests of each kind of data about the play were made. */
  requests: { beatmap: number; user: number; userBest: number };
  /** How many times the play's data was asked to judge the cards. */
  judged: number;
}

/** How the playback is started. */
interface Start {
  /** The project is not known when the playback starts: its boards are asked for after (the studio's). */
  late?: boolean;
  /** An Auto play (it has no replay, so no player to look up). */
  auto?: boolean;
  /** `ensure` is called again for the project this many times more. */
  again?: number;
}

/**
 * Starts a playback of `timeline`, with the play's data `data` judging the cards (none: it cannot
 * be judged), and says what it asked the website for once settled.
 */
async function ask(
  timeline: EditTimeline,
  data: SceneData | null,
  how: Start = {},
): Promise<Asked> {
  const website = bridge();
  vi.stubGlobal('window', { ord: website.ord });
  const parsed = parseBeatmap(osuFile({ hitObjects: ['100,100,1000,1,0'] }), 'stable');
  const fed = new WidgetFeed();
  let judged = 0;
  const boardsFor = (drawsPlace?: CardPlaceJudge): ProjectBoards =>
    projectBoards(timeline, 'horizontal', null, BUILTIN_STYLES, drawsPlace);
  feedWidgets(fed, [], {
    data: { parsed, beatmap: processBeatmap(parsed, { mods: [] }) } as PlayData,
    rules: createRules({ client: 'stable', mods: [] }),
    target: { setId: 'imported:set', filename: 'a.osu', skinId: 'builtin:clean' },
    replay:
      how.auto === true ? null : ({ beatmapMd5: MD5, playerName: SAMPLE_USER.username } as Replay),
    startTime: 0,
    playedAt: 0,
    boards: how.late === true ? () => clipBoards([]) : boardsFor,
    ...(data === null
      ? {}
      : {
          cardPlaces: () => {
            judged++;
            return cardPlaceJudge(data);
          },
        }),
  });
  await until(() => fed.isSettled);
  if (how.late === true) {
    for (let time = 0; time <= (how.again ?? 0); time++) await fed.ensure(boardsFor);
  }
  const filters = website.asked.map((mods) => mods.replace('HD', '').replace('NC', 'DT'));
  return {
    filters: [...new Set(filters)].sort(),
    requests: {
      beatmap: website.calls.get('osuApi.beatmap') ?? 0,
      user: website.calls.get('osuApi.user') ?? 0,
      userBest: website.calls.get('osuApi.userBest') ?? 0,
    },
    judged,
  };
}

/** The leaderboard filters a playback asked for. */
async function asked(
  timeline: EditTimeline,
  data: SceneData | null,
  late = false,
): Promise<string[]> {
  return (await ask(timeline, data, { late })).filters;
}

/** `timeline` without its cards: the leaderboard asks for the global board. */
function withoutCards(timeline: EditTimeline): EditTimeline {
  return {
    ...timeline,
    video: timeline.video.map((track) => ({
      ...track,
      clips: track.clips.filter((clip) => clip.kind !== 'scene'),
    })),
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('the boards asked for when a playback starts', () => {
  it('asks for those of the cards that draw their place, and not for that of a card that does not', async () => {
    const both = project();
    expect(await asked(both.timeline, ONLINE)).toEqual(['', 'DT', 'HR']);
    // B draws no place: its board is not asked for, A's is.
    expect(await asked(project(['b']).timeline, ONLINE)).toEqual(['', 'HR']);
    // A draws none: B's is.
    expect(await asked(project(['a']).timeline, ONLINE)).toEqual(['', 'DT']);
    expect(await asked(project(['a', 'b']).timeline, ONLINE)).toEqual(['']);
  });

  it('asks for the boards as before when the play’s data cannot judge the cards', async () => {
    expect(await asked(project(['b']).timeline, null)).toEqual(['', 'DT', 'HR']);
  });

  it('asks for no board of the cards of an Auto play', async () => {
    expect(await asked(project().timeline, AUTO)).toEqual(['']);
    // Judged from the data, not from the clip: the same cards of a play of a player ask for them.
    expect(await asked(project().timeline, ONLINE)).toEqual(['', 'DT', 'HR']);
  });

  it('asks for no board of the cards of a failed play, which has no place on the map', async () => {
    expect(await asked(project().timeline, FAILED)).toEqual(['']);
    expect(await asked(project().timeline, ONLINE)).toEqual(['', 'DT', 'HR']);
  });

  it('asks for them when the project is known after the playback started, as the studio does', async () => {
    expect(await asked(project(['b']).timeline, ONLINE, true)).toEqual(['', 'HR']);
    expect(await asked(project().timeline, AUTO, true)).toEqual(['']);
    expect(await asked(project().timeline, FAILED, true)).toEqual(['']);
    expect(await asked(project(['b']).timeline, null, true)).toEqual(['', 'DT', 'HR']);
  });

  it('judges each card alone: changing one leaves the other’s board asked for as it was', async () => {
    const before = await asked(project(['b']).timeline, ONLINE);
    expect(before).toContain('HR');
    for (const off of [[], ['b'], ['a']] as ('a' | 'b')[][]) {
      const now = await asked(project(off).timeline, ONLINE);
      // A's board follows A alone.
      expect(now.includes('HR')).toBe(!off.includes('a'));
      // B's board follows B alone.
      expect(now.includes('DT')).toBe(!off.includes('b'));
    }
  });
});

describe('what a playback asks the website about the play', () => {
  /** What a playback of a project with no card asks: the base behaviour (the data and no best scores). */
  const BASE = { beatmap: 1, user: 1, userBest: 0 };

  it('is the same with cards as without: the best scores are not asked for to judge them', async () => {
    const plain = await ask(withoutCards(project().timeline), ONLINE);
    expect(plain.requests).toEqual(BASE);
    expect(plain.judged).toBe(0);
    const paths: [string, EditTimeline, SceneData | null, Start][] = [
      ['cards that draw their place', project().timeline, ONLINE, {}],
      ['a card that draws none', project(['b']).timeline, ONLINE, {}],
      ['a failed play', project().timeline, FAILED, {}],
      ['the project known late', project(['b']).timeline, ONLINE, { late: true }],
      ['nothing to judge by', project().timeline, null, {}],
    ];
    for (const [name, timeline, data, how] of paths) {
      expect((await ask(timeline, data, how)).requests, name).toEqual(BASE);
    }
  });

  it('asks nothing of the player of an Auto play, and still no best scores', async () => {
    const auto = await ask(project().timeline, AUTO, { auto: true });
    expect(auto.requests).toEqual({ beatmap: 1, user: 0, userBest: 0 });
    expect(auto.filters).toEqual(['']);
  });

  it('does not work out what the cards draw when there is no card that asks for a board of its own', async () => {
    expect((await ask(withoutCards(project().timeline), ONLINE)).judged).toBe(0);
    // Nor when the project comes after the playback started, however often it is asked for.
    const late = await ask(withoutCards(project().timeline), ONLINE, { late: true, again: 2 });
    expect(late.judged).toBe(0);
    expect(late.filters).toEqual(['']);
  });

  it('works it out once, however often the boards are asked for', async () => {
    expect((await ask(project().timeline, ONLINE)).judged).toBe(1);
    expect((await ask(project().timeline, ONLINE, { late: true, again: 3 })).judged).toBe(1);
  });
});
