/** The pictures in the list of projects: loaded near the view only, and once for each file. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { until } from '../../../test-support/timing.ts';
import { ProjectPictures } from '../src/shell/projects/project-pictures.ts';
import { FakeElement, installFakeDom } from './fake-dom.ts';

const URL_A = 'ord://beatmapset/a/bg.jpg';
const BITMAP = { width: 144, height: 81 } as ImageBitmap;

let observed = new Set<unknown>();
let reach: (canvas: unknown, isIntersecting: boolean) => void;

class FakeObserver {
  constructor(told: (entries: unknown[], observer: FakeObserver) => void) {
    reach = (target, isIntersecting) => told([{ target, isIntersecting }], this);
  }
  observe = (target: unknown): void => void observed.add(target);
  unobserve = (target: unknown): void => void observed.delete(target);
  disconnect = (): void => observed.clear();
}

function pictures(request: () => Promise<ImageBitmap>, cached: ImageBitmap | null = null) {
  const loader = { cached: () => cached, request: vi.fn(request) };
  const scroller = new FakeElement('div') as unknown as HTMLElement;
  const list = new ProjectPictures(scroller, loader);
  const canvas = (): FakeElement => {
    const made = list.canvas(URL_A) as unknown as FakeElement & { getContext(): null };
    made.getContext = () => null;
    FakeElement.body.append(made);
    return made;
  };
  return { list, loader, canvas };
}

describe('the pictures in the list of projects', () => {
  beforeEach(() => {
    installFakeDom();
    observed = new Set();
    vi.stubGlobal('window', { devicePixelRatio: 1 });
    vi.stubGlobal('IntersectionObserver', FakeObserver);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('are asked for once their row comes near the view', async () => {
    const { loader, canvas } = pictures(async () => BITMAP);
    const row = canvas();
    reach(row, false);
    expect(loader.request).not.toHaveBeenCalled();
    reach(row, true);
    expect(loader.request).toHaveBeenCalledOnce();
    expect(observed.size).toBe(0);
    await until(() => row.classList.contains('is-in'));
  });

  it('leave their box empty when they are missing or refused', async () => {
    const { canvas } = pictures(() => Promise.reject(new Error('refused')));
    const row = canvas();
    reach(row, true);
    await until(() => !row.isConnected);
  });

  it('are not asked for any more once the list is drawn anew', () => {
    const { list, loader, canvas } = pictures(async () => BITMAP);
    const row = canvas();
    list.clear();
    expect(observed.size).toBe(0);
    reach(row, true);
    expect(loader.request).not.toHaveBeenCalled();
  });
});
