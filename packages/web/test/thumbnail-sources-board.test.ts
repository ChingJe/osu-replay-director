/**
 * The thumbnail's data is read for the board of its own Data: the place `{rank}`, the `#1` badge
 * and the caption show is the one among that board's scores, and a change of the Data options
 * reads it again.
 */
import { describe, expect, it, vi } from 'vitest';
import { boardQueryKey, newThumbnailDesign } from '@ord/core';
import type { BoardQuery } from '@ord/core';
import { ThumbnailSources } from '../src/thumbnail/thumbnail-sources.ts';

const DATA = { facts: {}, backgroundUrl: null, avatarUrl: null, label: 'play' };

describe('the thumbnail sources', () => {
  it('read the data for the board the design asks for, and again when it asks for another', async () => {
    const asked: string[] = [];
    const projectData = vi.fn(async (query: BoardQuery) => {
      asked.push(boardQueryKey(query));
      return DATA as never;
    });
    const sources = new ThumbnailSources({ projectData, toast: () => {}, changed: () => {} });
    const design = newThumbnailDesign();
    sources.follow(design);
    await sources.ready();
    // The same design again reads nothing more.
    sources.follow(design);
    await sources.ready();
    expect(asked).toHaveLength(1);
    sources.follow({ ...design, options: { ...design.options, order: 'score', boardSize: '50' } });
    await sources.ready();
    expect(asked).toHaveLength(2);
    expect(asked[1]).not.toBe(asked[0]);
    expect(JSON.parse(asked[1]!).slice(0, 2)).toEqual(['score', 50]);
  });

  it('read the data again once the website tells something new, showing the old until then', async () => {
    let version = 0;
    const projectData = vi.fn(async () => ({ ...DATA, label: `play ${version}` }) as never);
    const sources = new ThumbnailSources({
      projectData,
      toast: () => {},
      changed: () => {},
      version: () => version,
    });
    const design = newThumbnailDesign();
    sources.follow(design);
    await sources.ready();
    sources.follow(design);
    expect(projectData).toHaveBeenCalledTimes(1);
    version = 1;
    sources.follow(design);
    expect(sources.data?.label).toBe('play 0');
    await sources.ready();
    expect(sources.data?.label).toBe('play 1');
  });
});
