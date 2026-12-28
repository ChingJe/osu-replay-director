/** The studio's preview, when it is made: it takes the player's commands and hands the playhead the player's time. */
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_BOARD_QUERY } from '@ord/core';
import type { PreviewHostConfig } from '../src/studio/preview/preview-host.ts';
import { StudioPreview } from '../src/studio/control/preview-control.ts';
import type { PreviewOwner } from '../src/studio/control/preview-control.ts';

const made: { config: PreviewHostConfig; ready: boolean }[] = [];

vi.mock('../src/studio/preview/preview-host.ts', () => ({
  PreviewHost: class {
    ready = false;
    constructor(config: PreviewHostConfig) {
      made.push({ config, ready: false });
    }
    setVisible(): void {}
    dispose(): void {}
    sceneDataFor(query: unknown): unknown {
      return { of: query };
    }
  },
}));

function setUp(sessionTime: number | null) {
  const calls: string[] = [];
  const owner = {
    config: {
      range: { start: 100 },
      facts: { first: {}, others: [] },
      controller: {
        current: sessionTime === null ? null : { session: { time: sessionTime } },
        pause: () => calls.push('pause'),
        setDelegate: () => calls.push('delegate'),
      },
    },
    state: { project: { loudness: null }, setLoudness: () => {} },
    playhead: { adoptPlayer: (time: number) => calls.push(`adopt ${time}`) },
    open: () => true,
    place: () => calls.push('place'),
  } as unknown as PreviewOwner;
  const preview = new StudioPreview(owner);
  const host = made.at(-1);
  if (host === undefined) throw new Error('no host');
  const becomeReady = (): void => {
    Object.assign(preview['host'], { ready: true });
    host.config.changed();
  };
  return { calls, preview, host, becomeReady };
}

describe('the preview taking the player’s commands', () => {
  it('hands the playhead the time the player is at, once, when it is made', () => {
    const { calls, host, becomeReady } = setUp(4321);
    // Not made yet: it neither takes the commands nor moves the playhead.
    host.config.changed();
    expect(calls).toEqual(['place']);
    calls.length = 0;
    becomeReady();
    expect(calls).toEqual(['pause', 'delegate', 'adopt 4321', 'place']);
    // Later changes do not take the commands again.
    calls.length = 0;
    host.config.changed();
    expect(calls).toEqual(['place']);
  });

  it('gives the scene data of the board asked for, once it is made', () => {
    const { preview, becomeReady } = setUp(0);
    const query = { ...DEFAULT_BOARD_QUERY, order: 'score' as const };
    expect(preview.sceneDataFor(query)).toBeNull();
    becomeReady();
    expect(preview.sceneDataFor(query)).toEqual({ of: query });
  });

  it('uses time 0 when the player has no playback', () => {
    const { calls, becomeReady } = setUp(null);
    becomeReady();
    expect(calls).toContain('adopt 0');
  });
});
