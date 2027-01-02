/**
 * Whether the cards of a project draw the play's place, worked out when a job is made on the
 * command line (`replayOnline`): from the play's data before any board is asked for.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_STYLES } from '@ord/core';
import type { SceneClip } from '@ord/core/edit';
import { bridgeTo, quickClient } from '../../../test-support/website-application.ts';
import type { ClientSetup } from '../../../test-support/website-application.ts';
import type { ExportPlay } from '../src/export/export-play.ts';
import { replayOnline } from '../src/export/play-online.ts';
import { clipsOf, contextFor, pairOf } from './clip-independence-pairs.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';
import { MD5, ROUTES, TARGET, exportPlay, serve } from './website-play.ts';

const WITH_CARD = pairOf(
  newTimeline(),
  contextFor(BUILTIN_STYLES, FACTS),
  'scene:results',
  null,
).timeline;
const CARD = clipsOf(WITH_CARD).find(
  (clip): clip is SceneClip => clip.kind === 'scene' && clip.scene === 'results',
)!;
const CARDS_ONLY = {
  ...WITH_CARD,
  video: WITH_CARD.video.map((track) => ({
    ...track,
    clips: track.clips.filter((clip) => clip.kind === 'scene'),
  })),
};
let app: ClientSetup;

beforeEach(() => {
  app = quickClient();
  vi.spyOn(Date, 'now').mockImplementation(app.clock.now);
  serve(app);
  vi.stubGlobal('window', { ord: bridgeTo(app) });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const jobOf = (timeline: typeof WITH_CARD, played = exportPlay()) =>
  replayOnline('imported:r1', { setId: TARGET.setId, md5: MD5 }, timeline, played);

const boardsAsked = () =>
  app.website.apiRequests().filter((request) => request.startsWith(ROUTES.board));

describe('the judgement a command-line export makes of its cards', () => {
  it('says a card of a play of a known player draws its place, whose board is asked for', async () => {
    const { drawsPlace } = await jobOf(CARDS_ONLY);
    expect(drawsPlace?.(CARD, 'horizontal')).toBe(true);
    expect(boardsAsked()).toHaveLength(1);
  });

  it('says one of a play of Auto draws none, and asks for no board', async () => {
    const { play, ...rest } = exportPlay();
    const auto = { ...rest, play: { ...play, replay: null }, replayInfo: { playerName: 'Auto' } };
    const { drawsPlace } = await jobOf(CARDS_ONLY, auto as unknown as ExportPlay);
    expect(drawsPlace?.(CARD, 'horizontal')).toBe(false);
    expect(boardsAsked()).toEqual([]);
  });

  it('judges nothing for a project without a card', async () => {
    const without = { ...WITH_CARD, video: WITH_CARD.video.map((t) => ({ ...t, clips: [] })) };
    expect((await jobOf(without)).drawsPlace).toBeUndefined();
  });

  it('judges nothing, so every board is asked for, when the judgement cannot be made', async () => {
    // A play without the engine's result.
    const played = { ...exportPlay(), result: null } as unknown as ExportPlay;
    expect((await jobOf(CARDS_ONLY, played)).drawsPlace).toBeUndefined();
    expect(boardsAsked()).toHaveLength(1);
  });
});
