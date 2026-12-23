/**
 * What a saved frame waits for when the cards are judged first (`previewOnline` with `judge`): the
 * user is told once, and the boards are asked for after it.
 */
import { describe, expect, it, vi } from 'vitest';
import type { BoardQuery } from '@ord/core';
import type { EditTimeline } from '@ord/core/edit';
import { previewOnline } from '../src/export/job-online.ts';
import type { Ask } from '../src/playback/online-play.ts';

const TIMELINE = { video: [] } as unknown as EditTimeline;
const ASK: Ask = () => Promise.resolve(null);
const PARTS = { beatmap: null, player: null, avatars: [] };

/** A feed that is not settled until `settle`, and what it was asked for, in order. */
function fakeFeed() {
  const log: string[] = [];
  return {
    log,
    feed: {
      waitsFor: () => true,
      current: (queries?: readonly BoardQuery[]) => {
        log.push(`current ${queries?.length ?? '-'}`);
        return Promise.resolve(PARTS);
      },
      exportedBoards: () => [],
      topPlays: () => Promise.resolve(null),
      own: Promise.resolve(null),
    },
  };
}

describe('the judgement of the cards in a saved frame', () => {
  it('asks for the boards after the cards are judged, and tells the user once', async () => {
    const { feed, log } = fakeFeed();
    const waiting = vi.fn();
    const answer = await previewOnline(ASK, feed, TIMELINE, {
      waiting,
      open: () => true,
      boards: () => {
        log.push('boards');
        return [];
      },
      judge: () => {
        log.push('judge');
        return Promise.resolve();
      },
    });
    expect(answer).not.toBe('loading');
    expect(log).toEqual(['judge', 'boards', 'current 0']);
    expect(waiting).toHaveBeenCalledTimes(1);
  });

  it('is not used when nothing needs judging: the boards are asked for as they were', async () => {
    const { feed, log } = fakeFeed();
    await previewOnline(ASK, feed, TIMELINE, {
      waiting: () => {},
      open: () => true,
      boards: () => [],
    });
    expect(log).toEqual(['current 0']);
  });

  it('leaves a playback that was closed meanwhile alone', async () => {
    const { feed } = fakeFeed();
    let open = true;
    const answer = await previewOnline(ASK, feed, TIMELINE, {
      waiting: () => {},
      open: () => open,
      boards: () => [],
      judge: () => {
        open = false;
        return Promise.resolve();
      },
    });
    expect(answer).toBe('closed');
  });
});
