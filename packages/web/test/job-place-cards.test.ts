/**
 * Which cards of a job draw the play's place: a job made with that judgement records it
 * (`placeCards`), a command-line export asks the website only for the boards of those cards, and a
 * job without the record (an earlier version's) asks for every card's board as it always did.
 */
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_STYLES,
  DEFAULT_BOARD_QUERY,
  SAMPLE_SCENE_DATA,
  checkExportJob,
  parseExportJob,
} from '@ord/core';
import type { BoardQuery, CardPlaceJudge, ExportJob } from '@ord/core';
import type { EditContext, EditTimeline } from '@ord/core/edit';
import { replyOn } from '../../../test-support/website-answer.ts';
import { buildExportJob } from '../src/export/build-job.ts';
import type { ExportJobSource } from '../src/export/build-job.ts';
import { loadPlayOnline } from '../src/playback/online-play.ts';
import { projectBoardQueries } from '../src/playback/project-boards.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { cardPlaceJudge } from '../src/scenes/card-places.ts';
import { contextFor, pairOf, run } from './clip-independence-pairs.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';

const CTX: EditContext = contextFor(BUILTIN_STYLES, FACTS);
const SOURCE: ExportJobSource = {
  kind: 'replay',
  replayId: 'stable:0123abcd',
  beatmap: { setId: 'imported:Some Set', md5: 'ab'.repeat(16) },
  utcOffset: 0,
};

/** Two results cards (A: scores by pp, B: scores by score); B's best scores can be turned off, so that it draws no place. */
function twoCards(bPlace: boolean): { timeline: EditTimeline; a: string; b: string } {
  const pair = pairOf(newTimeline(), CTX, 'scene:results', null);
  const [a, b] = [pair.a.id, pair.b.id];
  let timeline = run(
    pair.timeline,
    { op: 'setLook', clips: [a, b], styleId: 'builtin:results.arc' },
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
  timeline = run(
    timeline,
    { op: 'setLook', clips: [b], option: { key: 'topPlays', value: bPlace } },
    CTX,
  );
  const cards = timeline.video.filter((track) =>
    track.clips.some((clip) => clip.id === a || clip.id === b),
  );
  return {
    timeline: {
      ...timeline,
      groups: [],
      links: [],
      video: cards.map((t) => ({ ...t, group: null })),
    },
    a,
    b,
  };
}

const orders = (queries: readonly BoardQuery[]): string[] =>
  queries.map((query) => query.order).sort();

/** The job of `timeline`, made with the judgement `SAMPLE_SCENE_DATA` gives its cards (or none). */
function jobOf(timeline: EditTimeline, judged: boolean): ExportJob {
  return buildExportJob({
    source: SOURCE,
    prefs: DEFAULT_PREFS,
    project: { skipIntro: false, timeline },
    drawsPlace: judged ? cardPlaceJudge(SAMPLE_SCENE_DATA) : undefined,
  });
}

describe('the cards a job records as drawing the play’s place', () => {
  it('lists the cards that draw it, and not the one that draws none', () => {
    const { timeline, a, b } = twoCards(false);
    const job = jobOf(timeline, true);
    expect(job.placeCards).toEqual([a]);
    expect(job.placeCards).not.toContain(b);
    expect(checkExportJob(job)).toBeNull();
  });

  it('lists every card that draws it', () => {
    const { timeline, a, b } = twoCards(true);
    expect(jobOf(timeline, true).placeCards?.sort()).toEqual([a, b].sort());
  });

  it('is left out of a job made without the judgement, which an earlier version’s job is too', () => {
    const { timeline } = twoCards(false);
    const job = jobOf(timeline, false);
    expect(Object.hasOwn(job, 'placeCards')).toBe(false);
    expect(checkExportJob(job)).toBeNull();
    expect(parseExportJob(job)).toEqual({ job });
  });
});

describe('the boards a command-line export asks for', () => {
  it('are those of the cards the job records, and every card’s when the cards are not judged', () => {
    const { timeline } = twoCards(false);
    const recorded = jobOf(timeline, true).placeCards ?? [];
    const asked = (judge: CardPlaceJudge | undefined) =>
      orders(projectBoardQueries(timeline, null, BUILTIN_STYLES, judge));
    expect(asked((card) => recorded.includes(card.id))).toEqual(['pp']);
    expect(asked(undefined)).toEqual(['pp', 'score']);
  });

  it('are those a function of what the website told names, when the play is loaded', async () => {
    const requests: string[] = [];
    const answers: Record<string, unknown> = {
      'osuApi.status': { state: 'connected' },
      'osuApi.beatmap': { beatmapId: 5, status: 'ranked' },
      'osuApi.leaderboard': { scores: [] },
    };
    const bridge = {
      invoke: async (channel: string) => {
        if (channel === 'osuApi.leaderboard') requests.push(channel);
        const value = answers[channel];
        return value === undefined ? { ok: false } : { ok: true, value: replyOn(channel, value) };
      },
    };
    const load = (queries: readonly BoardQuery[]) =>
      loadPlayOnline(bridge as never, {
        md5: 'ab'.repeat(16),
        playerName: '',
        replayMods: [],
        client: 'lazer',
        queries: async (parts) => (parts.beatmap === null ? [] : queries),
        topPlays: false,
        avatars: false,
        replayId: null,
      });
    await load([]);
    expect(requests).toEqual([]);
    await load([DEFAULT_BOARD_QUERY]);
    expect(requests.length).toBeGreaterThan(0);
  });
});
