/**
 * The count of the library's replay changes a board reads them again by (`watchLibraryReplays`).
 */
import { describe, expect, it } from 'vitest';
import type { OrdBridge } from '@ord/core';
import {
  libraryReplaysChanged,
  libraryReplaysGeneration,
  onLibraryReplaysChanged,
  watchLibraryReplays,
} from '../src/playback/library-replays.ts';

describe('the changes of the library’s replays', () => {
  it('counts the announcements of replays only, and listens once', () => {
    let announce: (event: { kinds: string[] }) => void = () => {};
    let listeners = 0;
    const ord = {
      on: (_name: string, listener: (event: { kinds: string[] }) => void) => {
        listeners++;
        announce = listener;
        return () => {};
      },
    } as unknown as Pick<OrdBridge, 'on'>;
    watchLibraryReplays(ord);
    watchLibraryReplays(ord);
    expect(listeners).toBe(1);
    const before = libraryReplaysGeneration();
    announce({ kinds: ['songs'] });
    expect(libraryReplaysGeneration()).toBe(before);
    announce({ kinds: ['songs', 'replays'] });
    expect(libraryReplaysGeneration()).toBe(before + 1);
  });

  it('tells its listeners after each change until they stop', () => {
    let told = 0;
    const stop = onLibraryReplaysChanged(() => told++);
    libraryReplaysChanged();
    libraryReplaysChanged();
    expect(told).toBe(2);
    stop();
    libraryReplaysChanged();
    expect(told).toBe(2);
  });
});
