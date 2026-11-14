/**
 * The frame the monitor shows while a clip's in or out point is dragged: the key frame first and
 * the exact frame after it, only the last asked for drawn, the file kept open for a while after
 * the drag so that the next one does not open it again.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PeekTarget } from '../src/studio/monitor/peek-target.ts';

const source = vi.hoisted(() => ({
  opened: [] as string[],
  closed: [] as string[],
  painted: [] as string[],
  /** Requests waiting to be answered: the test answers them. */
  pending: [] as { kind: 'key' | 'exact'; at: number; resolve: (frame: object) => void }[],
  failOpen: false,
}));

vi.mock('../src/render/media/source-frames.ts', () => ({
  SourceFrameCancelled: class extends Error {},
  paintFrame: (_canvas: unknown, frame: { name: string }) => source.painted.push(frame.name),
  SourceFrames: {
    open: async (sha256: string) => {
      if (source.failOpen) throw new Error('cannot open');
      source.opened.push(sha256);
      return {
        keyFrameAt: (at: number) =>
          new Promise((resolve) => source.pending.push({ kind: 'key', at, resolve })),
        exactAt: (at: number) =>
          new Promise((resolve) => source.pending.push({ kind: 'exact', at, resolve })),
        close: () => source.closed.push(sha256),
      };
    },
  },
}));

/** A stand-in for an element of the page: what the peek uses of one. */
class FakeNode {
  readonly tag: string;
  constructor(tag: string) {
    this.tag = tag;
  }
  hidden = false;
  textContent = '';
  className = '';
  readonly children: FakeNode[] = [];
  append(...nodes: (FakeNode | string | null)[]): void {
    for (const node of nodes) if (node instanceof FakeNode) this.children.push(node);
  }
  setAttribute(): void {}
  remove(): void {}
}

const { MonitorPeek } = await import('../src/studio/monitor/monitor-peek.ts');

const target = (frame: number, kind: PeekTarget['kind'] = 'In-point'): PeekTarget => ({
  sha256: 'a'.repeat(64),
  clip: 'clip',
  kind,
  at: frame,
  frame,
});

/** Lets the opening and the requests that follow it run. */
const settle = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(0);
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('document', { createElement: (tag: string) => new FakeNode(tag) });
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  for (const list of [source.opened, source.closed, source.painted, source.pending])
    list.length = 0;
  source.failOpen = false;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function tagOf(peek: InstanceType<typeof MonitorPeek>): string {
  const [tag] = (peek.element as unknown as FakeNode).children;
  return tag!.children.map((node) => node.textContent).join(' ');
}

describe('the peek in the monitor', () => {
  it('shows the key frame and then the exact one, labelled with the time in the file', async () => {
    const peek = new MonitorPeek(() => 'rec.mkv');
    peek.show(target(5_107_900));
    expect(peek.element.hidden).toBe(false);
    expect(tagOf(peek)).toBe('In-point rec.mkv · source 1:25:07.90');
    await settle();
    expect(source.pending.map(({ kind }) => kind)).toEqual(['key']);
    source.pending[0]!.resolve({ name: 'key' });
    await settle();
    expect(source.painted).toEqual(['key']);
    expect(source.pending.map(({ kind }) => kind)).toEqual(['key', 'exact']);
    source.pending[1]!.resolve({ name: 'exact' });
    await settle();
    expect(source.painted).toEqual(['key', 'exact']);
  });

  it('draws nothing that arrives after another frame was asked for or after it was hidden', async () => {
    const peek = new MonitorPeek(() => 'rec.mkv');
    peek.show(target(1000));
    await settle();
    peek.show(target(2000));
    await settle();
    // The first request answers late: it is dropped, the second is drawn.
    source.pending[0]!.resolve({ name: 'old' });
    await settle();
    expect(source.painted).toEqual([]);
    source.pending[1]!.resolve({ name: 'key 2000' });
    await settle();
    expect(source.painted).toEqual(['key 2000']);
    peek.hide();
    expect(peek.element.hidden).toBe(true);
    source.pending[2]!.resolve({ name: 'exact 2000' });
    await settle();
    expect(source.painted).toEqual(['key 2000']);
  });

  it('asks again only for another frame, not for the one it shows', async () => {
    const peek = new MonitorPeek(() => 'rec.mkv');
    peek.show(target(1000));
    peek.show(target(1000));
    await settle();
    expect(source.pending).toHaveLength(1);
    peek.show(target(1000, 'Out-point'));
    await settle();
    expect(source.pending).toHaveLength(2);
  });

  it('keeps the file open for a while after the drag, and closes it then', async () => {
    const peek = new MonitorPeek(() => 'rec.mkv');
    peek.show(target(1000));
    await settle();
    peek.hide();
    await vi.advanceTimersByTimeAsync(10_000);
    // Another drag soon after uses the file that is open.
    peek.show(target(3000));
    await settle();
    expect(source.opened).toHaveLength(1);
    peek.hide();
    await vi.advanceTimersByTimeAsync(14_000);
    expect(source.closed).toEqual([]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(source.closed).toHaveLength(1);
  });

  it('closes the file when it is destroyed', async () => {
    const peek = new MonitorPeek(() => 'rec.mkv');
    peek.show(target(1000));
    await settle();
    peek.destroy();
    await settle();
    expect(source.closed).toHaveLength(1);
  });

  it('lets go of a file that could not be opened without an error', async () => {
    source.failOpen = true;
    // An unhandled rejection fails the whole run, so reaching the end is the test.
    const peek = new MonitorPeek(() => 'rec.mkv');
    peek.show(target(1000));
    await settle();
    peek.hide();
    await vi.advanceTimersByTimeAsync(16_000);
    await settle();
    expect(source.closed).toEqual([]);
  });
});
