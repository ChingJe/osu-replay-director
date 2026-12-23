/**
 * What the player's export button does about the cards of the project: a project with cards has
 * them judged inside the wait for the online data and asks only for the boards of the cards that
 * draw the play's place; a project without cards has nothing to judge. And that an export the
 * user does not want without a skin leaves nothing.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BoardQuery } from '@ord/core';
import type { EditTimeline } from '@ord/core/edit';
import { newTimeline } from './project-fixtures.ts';

const calls = vi.hoisted(() => ({
  previewOnline: vi.fn(),
  openProjectExport: vi.fn(),
  toast: vi.fn(),
}));

vi.mock('../src/export/job-online.ts', () => ({ previewOnline: calls.previewOnline }));
vi.mock('../src/export-ui/export-host.ts', () => ({ openProjectExport: calls.openProjectExport }));
vi.mock('../src/export/export-source.ts', () => ({ exportSourceOf: () => Promise.resolve({}) }));
vi.mock('../src/ui/toast.ts', () => ({ showToast: calls.toast }));
vi.mock('../src/playback/online-play.ts', () => ({
  askThrough: () => () => Promise.resolve(null),
}));
vi.mock('../src/prefs/prefs-store.ts', () => ({ loadPrefs: () => ({}) }));

const { exportVideoOf } = await import('../src/play/export-video.ts');
type Ctx = Parameters<typeof exportVideoOf>[0];

/** `timeline` without its results cards: a project that draws no place. */
function withoutCards(timeline: EditTimeline): EditTimeline {
  return {
    ...timeline,
    video: timeline.video.map((track) => ({
      ...track,
      clips: track.clips.filter((clip) => clip.kind !== 'scene'),
    })),
  };
}

function contextOf(timeline: EditTimeline, judged: () => Promise<void>, drawsPlace: () => boolean) {
  const feed = {
    judgeCards: judged,
    exportedLocal: vi.fn(() => null),
    isSettled: true,
  };
  const session = { widgetFeed: feed, widgetSources: null };
  const studio = {
    exportProblem: () => null,
    cardPlaces: () => drawsPlace,
    showMixer: () => {},
  };
  const ctx = {
    options: { onPrefsChange: () => {} },
    project: { state: { committed: { timeline, auto: {} } } },
    controller: { pause: () => {}, current: { session } },
    loaded: { studio, playedAt: 1 },
    disposed: false,
    volume: {},
    skins: { hold: () => () => {}, beforeExport: () => Promise.resolve(new Set()) },
  } as unknown as Ctx;
  return { ctx, feed };
}

beforeEach(() => {
  vi.stubGlobal('window', { ord: {} });
  calls.previewOnline.mockReset().mockResolvedValue({ beatmap: null, boards: [] });
  calls.openProjectExport.mockReset().mockResolvedValue(undefined);
  calls.toast.mockReset();
});

describe('the export of the playback on screen', () => {
  it('has the cards judged inside the wait, and asks for the boards the studio’s judge allows', async () => {
    const timeline = newTimeline();
    const judged = vi.fn(() => Promise.resolve());
    const drawsPlace = vi.fn(() => false);
    const { ctx } = contextOf(timeline, judged, drawsPlace);
    await exportVideoOf(ctx)();
    expect(calls.previewOnline).toHaveBeenCalledTimes(1);
    const wait = calls.previewOnline.mock.calls[0]![3] as {
      judge?: () => Promise<void>;
      boards: () => BoardQuery[];
    };
    // The judgement is handed to the bounded wait, not awaited before it.
    expect(judged).not.toHaveBeenCalled();
    await wait.judge!();
    expect(judged).toHaveBeenCalledTimes(1);
    // No card draws a place by the judge: only the board of the leaderboard element is left.
    const kept = wait.boards();
    expect(drawsPlace).toHaveBeenCalled();
    expect(kept).toHaveLength(1);
    // The job gets the same judge.
    expect(calls.openProjectExport.mock.calls[0]![0].drawsPlace).toBe(drawsPlace);
  });

  it('has the requests that failed made again, however short ago', async () => {
    const { ctx } = contextOf(
      newTimeline(),
      () => Promise.resolve(),
      () => true,
    );
    await exportVideoOf(ctx)();
    expect(calls.previewOnline.mock.calls[0]![3]).toMatchObject({ retryFailed: true });
  });

  it('has nothing to judge in a project without cards', async () => {
    const { ctx } = contextOf(
      withoutCards(newTimeline()),
      () => Promise.resolve(),
      () => true,
    );
    await exportVideoOf(ctx)();
    const wait = calls.previewOnline.mock.calls[0]![3] as { judge?: unknown };
    expect(wait.judge).toBeUndefined();
  });

  it('says the data is still loading when the wait gives up, and leaves the button usable', async () => {
    calls.previewOnline.mockResolvedValueOnce('loading');
    const { ctx } = contextOf(
      newTimeline(),
      () => new Promise(() => {}),
      () => true,
    );
    const exportVideo = exportVideoOf(ctx);
    await exportVideo();
    expect(calls.openProjectExport).not.toHaveBeenCalled();
    expect(calls.toast).toHaveBeenCalledWith(expect.stringContaining('still loading'), 'warning');
    // Asked again: the first one is over.
    await exportVideo();
    expect(calls.previewOnline).toHaveBeenCalledTimes(2);
  });

  it('makes no job of another version opened meanwhile', async () => {
    const { ctx } = contextOf(
      newTimeline(),
      () => Promise.resolve(),
      () => true,
    );
    const state = ctx.project.state as unknown as { lineage: object };
    state.lineage = {};
    await exportVideoOf(ctx)();
    const { stillOpen } = calls.openProjectExport.mock.calls[0]![0] as { stillOpen(): boolean };
    expect(stillOpen()).toBe(true);
    state.lineage = {};
    expect(stillOpen()).toBe(false);
  });

  it('makes no job and holds nothing back when the user cancels over a skin', async () => {
    const { ctx } = contextOf(
      newTimeline(),
      () => Promise.resolve(),
      () => true,
    );
    const release = vi.fn();
    const beforeExport = vi.fn<Ctx['skins']['beforeExport']>().mockResolvedValueOnce(null);
    Object.assign(ctx.skins, { hold: () => release, beforeExport });
    const exportVideo = exportVideoOf(ctx);
    await exportVideo();
    expect(calls.openProjectExport).not.toHaveBeenCalled();
    expect(calls.toast).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(1);
    // The next try can go through.
    const without = new Set(['stable:Far']);
    beforeExport.mockResolvedValueOnce(without);
    await exportVideo();
    expect(calls.openProjectExport.mock.calls[0]![0].without).toBe(without);
    expect(release).toHaveBeenCalledTimes(2);
  });
});
