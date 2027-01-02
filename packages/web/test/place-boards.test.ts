/**
 * A card whose look is known to draw no place does not ask the website for a board: it is left
 * out of the boards the player, the preview and an export job load, and it has no board mark on
 * the time line. Each card is judged from its own look, options and values only, and a card that
 * draws its place again is asked for as usual.
 */
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_STYLES,
  SAMPLE_SCENE_DATA,
  boardQueryKey,
  createStyleRegistry,
  exportBoardKey,
  jobBoardQueries,
} from '@ord/core';
import type { BoardQuery, SceneData } from '@ord/core';
import type { EditContext, EditTimeline, SceneClip } from '@ord/core/edit';
import { lacksCardRows, missingCardBoards } from '../src/export/card-boards.ts';
import { projectBoardQueries } from '../src/playback/project-boards.ts';
import { cardPlaceJudge } from '../src/scenes/card-places.ts';
import { boardBadgeText } from '../src/studio/timeline/board-badge.ts';
import { clipsOf, contextFor, pairOf, run } from './clip-independence-pairs.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';
import { LOOK_IDS } from '../../core/src/theme/looks.ts';

const ONLINE: SceneData = SAMPLE_SCENE_DATA;
const AUTO: SceneData = { ...ONLINE, play: { ...ONLINE.play, auto: true } };
const CTX: EditContext = contextFor(BUILTIN_STYLES, FACTS);

/**
 * A time line of two results cards only (A and B), each asking for a board of its own: A for the
 * scores by pp, B for the scores by score, so that the boards tell whose they are.
 */
function twoCards(look = 'arc'): { timeline: EditTimeline; a: string; b: string } {
  const pair = pairOf(newTimeline(), CTX, 'scene:results', null);
  const { a, b } = { a: pair.a.id, b: pair.b.id };
  let timeline = run(
    pair.timeline,
    { op: 'setLook', clips: [a, b], styleId: `builtin:results.${look}` },
    CTX,
  );
  timeline = run(
    timeline,
    { op: 'setLook', clips: [a], option: { key: 'order', value: 'pp' } },
    CTX,
  );
  timeline = run(
    timeline,
    { op: 'setLook', clips: [b], option: { key: 'order', value: 'score' } },
    CTX,
  );
  return {
    timeline: {
      ...timeline,
      groups: [],
      links: [],
      video: timeline.video
        .filter((track) => track.clips.some((clip) => clip.id === a || clip.id === b))
        .map((track) => ({ ...track, group: null })),
    },
    a,
    b,
  };
}

function cardOf(timeline: EditTimeline, id: string): SceneClip {
  return clipsOf(timeline).find((clip) => clip.id === id) as SceneClip;
}

/** `timeline` with the best scores of card `id` turned off or on (off: its look draws no place). */
function withBestScores(timeline: EditTimeline, id: string, on: boolean): EditTimeline {
  return run(timeline, { op: 'setLook', clips: [id], option: { key: 'topPlays', value: on } }, CTX);
}

const orders = (queries: readonly BoardQuery[]): string[] =>
  queries.map((query) => query.order).sort();

describe('the boards of a project with a card that draws no place', () => {
  it('lists the board of each card that draws its place, without the board of the one that does not', () => {
    const { timeline, a, b } = twoCards();
    const judge = cardPlaceJudge(ONLINE);
    expect(
      orders(projectBoardQueries(timeline, 'horizontal', null, BUILTIN_STYLES, judge)),
    ).toEqual(['pp', 'score']);
    const bOff = withBestScores(timeline, b, false);
    expect(orders(projectBoardQueries(bOff, 'horizontal', null, BUILTIN_STYLES, judge))).toEqual([
      'pp',
    ]);
    const aOff = withBestScores(timeline, a, false);
    expect(orders(projectBoardQueries(aOff, 'horizontal', null, BUILTIN_STYLES, judge))).toEqual([
      'score',
    ]);
    const bothOff = withBestScores(bOff, a, false);
    expect(projectBoardQueries(bothOff, 'horizontal', null, BUILTIN_STYLES, judge)).toEqual([]);
  });

  it.each(LOOK_IDS)('leaves out the board of a card in the %s look that draws no place', (look) => {
    const { timeline, a, b } = twoCards(look);
    const judge = cardPlaceJudge(ONLINE);
    expect(
      orders(projectBoardQueries(timeline, 'horizontal', null, BUILTIN_STYLES, judge)),
    ).toEqual(['pp', 'score']);
    const off = withBestScores(timeline, b, false);
    expect(orders(projectBoardQueries(off, 'horizontal', null, BUILTIN_STYLES, judge))).toEqual([
      'pp',
    ]);
    expect(cardOf(off, a).styleId).toBe(`builtin:results.${look}`);
  });

  it('asks for the board again when the card draws its place again', () => {
    const { timeline, b } = twoCards();
    const judge = cardPlaceJudge(ONLINE);
    const off = withBestScores(timeline, b, false);
    expect(orders(projectBoardQueries(off, 'horizontal', null, BUILTIN_STYLES, judge))).toEqual([
      'pp',
    ]);
    const on = withBestScores(off, b, true);
    expect(orders(projectBoardQueries(on, 'horizontal', null, BUILTIN_STYLES, judge))).toEqual([
      'pp',
      'score',
    ]);
  });

  it('keeps what the card stored: the board it asks for is the one its Data names', () => {
    const { timeline, b } = twoCards();
    const off = withBestScores(timeline, b, false);
    expect(cardOf(off, b).options.order).toBe('score');
    const back = withBestScores(off, b, true);
    expect(cardOf(back, b).options.order).toBe('score');
  });

  it('leaves out the cards of an Auto play, which draw no place', () => {
    const { timeline } = twoCards();
    expect(
      projectBoardQueries(timeline, 'horizontal', null, BUILTIN_STYLES, cardPlaceJudge(AUTO)),
    ).toEqual([]);
  });

  it('leaves out the cards of a failed play, which is placed nowhere, and their board mark', () => {
    const { timeline, a } = twoCards();
    const failed: SceneData = {
      ...ONLINE,
      play: { ...ONLINE.play, grade: 'F', pp: null, failed: { atMs: 58_000, fraction: 0.45 } },
      online: { ...ONLINE.online!, topPlayIndex: null },
    };
    const judge = cardPlaceJudge(failed);
    expect(projectBoardQueries(timeline, 'horizontal', null, BUILTIN_STYLES, judge)).toEqual([]);
    expect(boardBadgeText(cardOf(timeline, a), 'horizontal', [], judge)).toBeNull();
  });

  it('asks as it always did while the play’s data is not there to tell', () => {
    const { timeline, b } = twoCards();
    const off = withBestScores(timeline, b, false);
    expect(
      orders(projectBoardQueries(off, 'horizontal', null, BUILTIN_STYLES, cardPlaceJudge(null))),
    ).toEqual(['pp', 'score']);
    expect(orders(projectBoardQueries(off, 'horizontal', null, BUILTIN_STYLES))).toEqual([
      'pp',
      'score',
    ]);
  });

  it('judges each card alone: editing one leaves the other’s board and mark as they were', () => {
    const { timeline, a, b } = twoCards();
    const judge = cardPlaceJudge(ONLINE);
    const mark = (tl: EditTimeline, id: string) =>
      boardBadgeText(cardOf(tl, id), 'horizontal', [], judge);
    const aBefore = mark(timeline, a);
    const aQuery = projectBoardQueries(
      withBestScores(timeline, b, false),
      'horizontal',
      null,
      BUILTIN_STYLES,
      judge,
    )
      .map(boardQueryKey)
      .join();
    for (const on of [false, true]) {
      const edited = withBestScores(timeline, b, on);
      expect(mark(edited, a)).toBe(aBefore);
      const asked = projectBoardQueries(edited, 'horizontal', null, BUILTIN_STYLES, judge).filter(
        (query) => query.order === 'pp',
      );
      expect(asked.map(boardQueryKey).join()).toBe(aQuery);
    }
    // And the other way round.
    const bBefore = mark(timeline, b);
    expect(mark(withBestScores(timeline, a, false), b)).toBe(bBefore);
  });
});

describe('the boards of an export job', () => {
  it('have none for a card that draws no place', () => {
    const { timeline, b } = twoCards();
    const judge = cardPlaceJudge(ONLINE);
    expect(orders(jobBoardQueries(timeline, 'horizontal', BUILTIN_STYLES, judge))).toEqual([
      'pp',
      'score',
    ]);
    const off = withBestScores(timeline, b, false);
    expect(orders(jobBoardQueries(off, 'horizontal', BUILTIN_STYLES, judge))).toEqual(['pp']);
    // Without a judgement a card is asked for, as before.
    expect(orders(jobBoardQueries(off, 'horizontal', BUILTIN_STYLES))).toEqual(['pp', 'score']);
  });
});

describe('the board mark of a card', () => {
  it('is drawn for a card that draws its place and not for one that does not', () => {
    const { timeline, a, b } = twoCards();
    const judge = cardPlaceJudge(ONLINE);
    expect(boardBadgeText(cardOf(timeline, a), 'horizontal', [], judge)).toBe('Global · PP');
    expect(boardBadgeText(cardOf(timeline, b), 'horizontal', [], judge)).toBe('Global · Score');
    const off = withBestScores(timeline, b, false);
    expect(boardBadgeText(cardOf(off, b), 'horizontal', [], judge)).toBeNull();
    expect(boardBadgeText(cardOf(off, a), 'horizontal', [], judge)).toBe('Global · PP');
    // The mark comes back with the place.
    const on = withBestScores(off, b, true);
    expect(boardBadgeText(cardOf(on, b), 'horizontal', [], judge)).toBe('Global · Score');
  });

  it('is drawn as before while the play’s data is not there to tell', () => {
    const { timeline, b } = twoCards();
    const off = withBestScores(timeline, b, false);
    expect(boardBadgeText(cardOf(off, b), 'horizontal', [], cardPlaceJudge(null))).toBe(
      'Global · Score',
    );
    expect(boardBadgeText(cardOf(off, b), 'horizontal')).toBe('Global · Score');
  });

  it('is not drawn for the cards of an Auto play', () => {
    const { timeline, a } = twoCards();
    expect(boardBadgeText(cardOf(timeline, a), 'horizontal', [], cardPlaceJudge(AUTO))).toBeNull();
  });

  it('is drawn for an element whatever the judgement says', () => {
    const board = clipsOf(newTimeline()).find(
      (clip) => clip.kind === 'element' && clip.type === 'leaderboard',
    )!;
    expect(boardBadgeText(board as never, 'horizontal', [], cardPlaceJudge(AUTO))).toBe(
      'Global · PP',
    );
  });
});

describe('the cards of an export job whose board it does not keep', () => {
  /** A job's online data that keeps the global board only. */
  const keeps = (...boards: BoardQuery[]) =>
    ({
      beatmap: { beatmapId: 1 },
      boards: boards.map((query) => ({ ...exportBoardKey(query), scores: [] })),
    }) as never;

  it('is told when a card that draws its place has none, and not for one that draws none', () => {
    const { timeline, a, b } = twoCards();
    const online = keeps(
      ...projectBoardQueries(timeline, 'horizontal', null, BUILTIN_STYLES, () => false),
    );
    // Neither board is kept: both cards draw a place on this play.
    expect(missingCardBoards(timeline, 'horizontal', online, ONLINE, BUILTIN_STYLES)).toHaveLength(
      2,
    );
    // B draws none: only A's board is missing.
    const off = withBestScores(timeline, b, false);
    expect(missingCardBoards(off, 'horizontal', online, ONLINE, BUILTIN_STYLES)).toHaveLength(1);
    // Neither draws one (Auto) or the play failed: nothing is lost.
    expect(missingCardBoards(timeline, 'horizontal', online, AUTO, BUILTIN_STYLES)).toEqual([]);
    expect(a).not.toBe(b);
  });

  it('is not told when the board is kept, or when the website told nothing of the play', () => {
    const { timeline } = twoCards();
    const all = projectBoardQueries(timeline, 'horizontal', null, BUILTIN_STYLES);
    expect(
      missingCardBoards(timeline, 'horizontal', keeps(...all), ONLINE, BUILTIN_STYLES),
    ).toEqual([]);
    expect(
      missingCardBoards(
        timeline,
        'horizontal',
        { beatmap: null, boards: [] } as never,
        ONLINE,
        BUILTIN_STYLES,
      ),
    ).toEqual([]);
  });
});

describe('the library rows of the cards of an export job', () => {
  /** The built-in styles, whose results card (a third-party one may) also says where its scores come from. */
  const WITH_ROWS = createStyleRegistry(
    BUILTIN_STYLES.styles.map((style) =>
      style.id === 'builtin:results.arc'
        ? {
            ...style,
            options: [
              ...style.options,
              {
                key: 'scoresFrom',
                kind: 'enum',
                label: 'Scores from',
                default: 'website',
                choices: [
                  { value: 'website', label: 'Website' },
                  { value: 'local', label: 'Local replays' },
                ],
              },
            ],
          }
        : style,
    ),
  );

  it('are told missing for a card that draws its place from the library, and not otherwise', () => {
    const { timeline, a } = twoCards();
    const local = run(
      timeline,
      { op: 'setLook', clips: [a], option: { key: 'scoresFrom', value: 'local' } },
      contextFor(WITH_ROWS, FACTS),
    );
    expect(lacksCardRows(local, 'horizontal', null, ONLINE, WITH_ROWS)).toBe(true);
    expect(lacksCardRows(local, 'horizontal', undefined, ONLINE, WITH_ROWS)).toBe(true);
    // The job keeps the rows, or the card draws no place (Auto, or its best scores off).
    expect(lacksCardRows(local, 'horizontal', { rows: [] } as never, ONLINE, WITH_ROWS)).toBe(
      false,
    );
    expect(lacksCardRows(local, 'horizontal', null, AUTO, WITH_ROWS)).toBe(false);
    expect(
      lacksCardRows(withBestScores(local, a, false), 'horizontal', null, ONLINE, WITH_ROWS),
    ).toBe(false);
    // Cards of the website only ask for no library rows.
    expect(lacksCardRows(timeline, 'horizontal', null, ONLINE, WITH_ROWS)).toBe(false);
  });
});

describe('the judgement of a card', () => {
  it('counts what cannot be worked out as drawing the place, whatever throws', () => {
    const { timeline, a } = twoCards();
    const card = cardOf(timeline, a);
    const judge = cardPlaceJudge(ONLINE);
    expect(judge(card, 'horizontal')).toBe(true);
    // A theme the look cannot be drawn with makes the parameters throw: the card is not left out.
    const broken = { ...card, theme: undefined } as unknown as SceneClip;
    expect(judge(broken, 'horizontal')).toBe(true);
    // A card the data does not judge (a failed play) is still left out by the data alone.
    const off = withBestScores(timeline, a, false);
    expect(judge(cardOf(off, a), 'horizontal')).toBe(false);
  });

  it('judges a play of an unknown player alike before the boards are loaded and after', () => {
    const { timeline, a } = twoCards();
    // A card with best scores of its own draws them (and so a place) whoever the player is; this
    // one has none.
    const { topPlays: _own, ...card } = cardOf(timeline, a);
    // The data of a player the website does not have has no online part, whether or not a board
    // is loaded (see `sceneOnline`), so the data made when the playback starts and the preview's
    // are judged alike: no place for the play.
    const unknown: SceneData = {
      ...ONLINE,
      player: { ...ONLINE.player, online: null },
      online: null,
    };
    expect(cardPlaceJudge(unknown)(card as SceneClip, 'horizontal')).toBe(false);
    // A known player is judged by what the data says.
    expect(cardPlaceJudge(ONLINE)(card as SceneClip, 'horizontal')).toBe(true);
  });
});
