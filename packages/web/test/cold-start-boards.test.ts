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
  BoardQuery,
  CardPlaceJudge,
  IpcChannel,
  IpcRequest,
  IpcResult,
  OrdBridge,
  Replay,
  SceneData,
} from '@ord/core';
import type { EditContext, EditTimeline } from '@ord/core/edit';
import { osuFile } from '../../../test-support/osu-file.ts';
import { SAMPLE_USER } from '../../../test-support/scene-data.ts';
import type { PlayData } from '../src/playback/load.ts';
import { projectBoardQueries } from '../src/playback/project-boards.ts';
import { WidgetFeed, feedWidgets } from '../src/playback/widget-sources.ts';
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
  const answers: Partial<Record<IpcChannel, (request: never) => unknown>> = {
    'osuApi.status': () => ({ state: 'connected' }),
    'osuApi.beatmap': () => ({ beatmapId: 9001, beatmapsetId: 3001, status: 'ranked' }),
    'osuApi.cachedLeaderboard': () => null,
    'osuApi.leaderboard': (request: { mods: string[] }) => {
      asked.push(request.mods.join(''));
      return { beatmapId: 9001, mods: request.mods, scores: [], fetchedAt: 0 };
    },
    'osuApi.user': () => SAMPLE_USER,
    'osuApi.userBest': () => [],
    'osuApi.pictures': () => [],
    'library.listSkins': () => [],
  };
  const ord: Pick<OrdBridge, 'invoke'> = {
    invoke: async <C extends IpcChannel>(channel: C, request: IpcRequest<C>) => {
      const answer = answers[channel];
      if (answer === undefined) {
        return { ok: false, error: { code: 'INTERNAL', message: 'not here' } } as IpcResult<never>;
      }
      return { ok: true, value: answer(request as never) } as IpcResult<never>;
    },
  };
  return { ord, asked };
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

/**
 * The website's leaderboards a playback of `timeline` asks for, once it is settled, when the
 * play's data (`data`) judges the cards (none: it cannot be judged).
 */
async function asked(
  timeline: EditTimeline,
  data: SceneData | null,
  /** The project is not known when the playback starts: its boards are asked for after (the studio's). */
  late = false,
): Promise<string[]> {
  const website = bridge();
  vi.stubGlobal('window', { ord: website.ord });
  const parsed = parseBeatmap(osuFile({ hitObjects: ['100,100,1000,1,0'] }));
  const fed = new WidgetFeed();
  const boardsFor = (drawsPlace?: CardPlaceJudge): BoardQuery[] =>
    projectBoardQueries(timeline, null, BUILTIN_STYLES, drawsPlace);
  feedWidgets(fed, [], {
    data: { parsed, beatmap: processBeatmap(parsed, { mods: [] }) } as PlayData,
    rules: createRules({ client: 'stable', mods: [] }),
    target: { setId: 'imported:set', filename: 'a.osu', skinId: 'builtin:clean' },
    replay: { beatmapMd5: MD5, playerName: SAMPLE_USER.username } as Replay,
    startTime: 0,
    playedAt: 0,
    boards: late ? [] : boardsFor(),
    boardsFor: late ? () => [] : boardsFor,
    ...(data === null ? {} : { cardPlaces: () => cardPlaceJudge(data) }),
  });
  await until(() => fed.isSettled);
  if (late) await fed.ensure(boardsFor);
  // A filter with HD is asked with and without it, and NC counts as DT: one name for each filter.
  const filters = website.asked.map((mods) => mods.replace('HD', '').replace('NC', 'DT'));
  return [...new Set(filters)].sort();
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
