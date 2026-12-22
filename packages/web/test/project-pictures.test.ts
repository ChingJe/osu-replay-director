/** The pictures in the list of projects: loaded near the view only, and once for each file. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { until } from '../../../test-support/timing.ts';
import { PictureBudget } from '../src/library/picture-budget.ts';
import { Thumbnails } from '../src/library/thumbnails.ts';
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

/** The pictures of a list over the real cache of thumbnails, whose decoder answers when `decoded` is asked to. */
function pictures() {
  const decodes: { url: string; signal: AbortSignal; end: (bitmap: ImageBitmap | null) => void }[] =
    [];
  const budget = new PictureBudget<ImageBitmap>({ limitBytes: 1e9, sizeOf: () => 1 });
  const thumbnails = new Thumbnails<ImageBitmap>({
    cache: budget.scope(),
    decode: (url, _, signal) =>
      new Promise((resolve, reject) => {
        const end = (bitmap: ImageBitmap | null): void =>
          bitmap === null ? reject(new Error('refused')) : resolve(bitmap);
        decodes.push({ url, signal, end });
      }),
    setTimer: (run) => {
      run();
      return 0;
    },
    clearTimer: () => {},
  });
  const list = new ProjectPictures(new FakeElement('div') as unknown as HTMLElement, thumbnails);
  const row = (url = URL_A): Row => {
    const canvas = list.canvas(url) as unknown as Row;
    canvas.getContext = () => null;
    FakeElement.body.append(canvas);
    return canvas;
  };
  return { list, row, decodes, budget };
}

type Row = FakeElement & { width?: number; getContext(): null };
const painted = (row: Row): boolean => row.classList.contains('is-in');

describe('the pictures in the list of projects', () => {
  beforeEach(() => {
    installFakeDom();
    // A canvas painted when it is made has no `getContext` of `row` yet.
    Object.assign(FakeElement.prototype, { getContext: () => null });
    observed = new Set();
    vi.stubGlobal('window', { devicePixelRatio: 1 });
    vi.stubGlobal('IntersectionObserver', FakeObserver);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('are asked for once their row comes near the view', async () => {
    const { row, decodes } = pictures();
    const one = row();
    reach(one, false);
    expect(decodes).toHaveLength(0);
    reach(one, true);
    expect(decodes).toHaveLength(1);
    expect(observed.size).toBe(0);
    decodes[0]!.end(BITMAP);
    await until(() => painted(one));
  });

  it('are asked for once for all rows of one picture', async () => {
    const { row, decodes } = pictures();
    const rows = [row(), row(), row()];
    for (const one of rows) reach(one, true);
    expect(decodes).toHaveLength(1);
    decodes[0]!.end(BITMAP);
    await until(() => rows.every(painted));
    expect(painted(row())).toBe(true);
  });

  it('leave their box empty when they fail, and are asked for again in a new drawing', async () => {
    const { list, row, decodes } = pictures();
    const one = row();
    reach(one, true);
    decodes[0]!.end(null);
    await until(() => !one.isConnected);
    list.clear();
    const again = row();
    reach(again, true);
    expect(decodes).toHaveLength(2);
    decodes[1]!.end(BITMAP);
    await until(() => painted(again));
  });

  it('stop loading when the list is drawn anew, and load for its new rows', async () => {
    const { list, row, decodes } = pictures();
    const old = [row(), row('ord://beatmapset/b/bg.jpg')];
    reach(old[0], true);
    list.clear();
    expect(observed.size).toBe(0);
    expect(decodes[0]!.signal.aborted).toBe(true);
    reach(old[1], true);
    expect(decodes).toHaveLength(1);
    const now = row();
    reach(now, true);
    expect(decodes).toHaveLength(2);
    decodes[0]!.end(BITMAP);
    decodes[1]!.end(BITMAP);
    await until(() => painted(now));
    expect(painted(old[0]!)).toBe(false);
    expect(old[0]!.isConnected).toBe(true);
  });

  it('keep the decoded ones when the list is hidden, and give them back when it is done with', async () => {
    const { list, row, decodes, budget } = pictures();
    const one = row();
    reach(one, true);
    decodes[0]!.end(BITMAP);
    await until(() => painted(one));
    expect(one.width).toBe(BITMAP.width);
    list.clear();
    expect(one.width).toBe(0);
    expect(budget.size).toBe(1);
    list.stop();
    expect(budget.size).toBe(0);
  });
});
