import { PEAKS_PER_WINDOW } from '@ord/core';
import type { AudioClip, EditTimeline } from '@ord/core/edit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TrackPeaks, shownWindows } from '../src/studio/timeline/wave/container-peaks.ts';
import { WaveformStore } from '../src/studio/timeline/wave/wave-store.ts';
import type { OpenTrack } from '../src/studio/timeline/wave/container-peaks.ts';
import { WaveLayer } from '../src/studio/timeline/wave/wave-layer.ts';
import { waveSourceOf } from '../src/studio/timeline/wave/wave-sources.ts';
import type {
  ShownRange,
  WaveAnswer,
  WavePeaks,
  WaveSource,
} from '../src/studio/timeline/wave/wave-store.ts';
import { assetContentChanged } from '../src/render/media/asset-content.ts';
import { WINDOW_FRAMES } from '../src/render/media/sparse-pcm.ts';
import { nextTurn, quietFor, until } from '../../../test-support/timing.ts';

const RATE = 48_000;
/** The length of a window, ms. */
const WINDOW_MS = (WINDOW_FRAMES * 1000) / RATE;

describe('the windows a clip shows', () => {
  it('are those its part of the file lies in', () => {
    expect(shownWindows({ inPoint: 0, duration: 1000, loop: false }, RATE, 10, 100_000)).toEqual([
      0,
    ]);
    expect(
      shownWindows({ inPoint: WINDOW_MS - 100, duration: 300, loop: false }, RATE, 10, 100_000),
    ).toEqual([0, 1]);
    // Far into a long file: only the windows of the part.
    expect(
      shownWindows({ inPoint: 5_021_000, duration: 30_000, loop: false }, RATE, 700, 7_200_000),
    ).toEqual([459, 460, 461, 462]);
  });

  it('stop at the end of the track, and wrap for a clip that loops', () => {
    expect(shownWindows({ inPoint: 0, duration: 999_999, loop: false }, RATE, 2, 20_000)).toEqual([
      0, 1,
    ]);
    // A loop shown for longer than the file plays all of it; one that wraps plays its end and its start.
    expect(shownWindows({ inPoint: 0, duration: 99_999, loop: true }, RATE, 3, 30_000)).toEqual([
      0, 1, 2,
    ]);
    expect(
      shownWindows({ inPoint: 25_000, duration: 10_000, loop: true }, RATE, 3, 30_000),
    ).toEqual([0, 2]);
  });
});

/** A track of an hour whose window `w` has peaks of `(w + 1) / 1000`; counts what is asked of it. */
function fakeTrack(gate: () => Promise<void> = nextTurn) {
  const seen = { opened: 0, closed: 0, decoded: [] as number[] };
  const open = async (): Promise<OpenTrack> => {
    seen.opened++;
    return {
      binMs: WINDOW_MS / PEAKS_PER_WINDOW,
      rate: RATE,
      windows: Math.ceil(3_600_000 / WINDOW_MS),
      durationMs: 3_600_000,
      async peaksOf(w) {
        seen.decoded.push(w);
        await gate();
        return new Float32Array(PEAKS_PER_WINDOW).fill((w + 1) / 1000);
      },
      close: () => void seen.closed++,
    };
  };
  return { seen, open };
}

describe('the waveforms of a container’s sound', () => {
  afterEach(() => void vi.unstubAllGlobals());
  const clipOf = (over: { inPoint?: number; duration?: number; stream?: number } = {}) =>
    ({
      kind: 'media',
      source: { kind: 'asset', asset: { sha256: 'b'.repeat(64), type: 'mp4', name: 'a.mp4' } },
      inPoint: 0,
      duration: 60_000,
      stream: 0,
      loop: false,
      speed: 1,
      ...over,
    }) as unknown as AudioClip;
  const sourceOf = (clip: AudioClip, open: () => Promise<OpenTrack | null>): WaveSource => {
    const source = waveSourceOf(clip, { songUrl: null })!;
    return {
      ...source,
      parts: { shown: source.parts!.shown, open: () => new TrackPeaks(open) },
    };
  };
  const peakAt = (answer: WaveAnswer, w: number): number =>
    answer === null || answer === 'failed' ? Number.NaN : answer.peaks[w * PEAKS_PER_WINDOW]!;

  it('are made once for a clip that is trimmed, and shown at every move of its edge', async () => {
    const store = new WaveformStore(() => null);
    const { seen, open } = fakeTrack();
    const ready = vi.fn();
    expect(store.get(sourceOf(clipOf(), open), ready)).toBeNull();
    await until(() => ready.mock.calls.length === 1);
    const first = store.get(sourceOf(clipOf(), open), ready);
    const windows = seen.decoded.length;
    for (let i = 1; i <= 200; i++) {
      const trimmed = clipOf({ duration: 60_000 - i * 100, inPoint: i * 10 });
      expect(store.get(sourceOf(trimmed, open), ready)).toBe(first);
    }
    await nextTurn();
    expect(seen).toMatchObject({ opened: 1, closed: 1 });
    expect(seen.decoded).toHaveLength(windows);
  });

  it('show what there is while a longer clip gets the windows it is missing, each decoded once', async () => {
    const store = new WaveformStore(() => null);
    let release = (): void => {};
    let held = false;
    const { seen, open } = fakeTrack(() =>
      held ? new Promise((resolve) => (release = resolve)) : nextTurn(),
    );
    const ready = vi.fn();
    store.get(sourceOf(clipOf({ duration: 1000 }), open), ready);
    await until(() => ready.mock.calls.length === 1);
    held = true;
    const longer = (ms: number) => sourceOf(clipOf({ duration: WINDOW_MS + ms }), open);
    for (let ms = 1; ms < 50; ms++) {
      const answer = store.get(longer(ms), ready);
      expect(answer).toMatchObject({ partial: true });
      expect(peakAt(answer, 0)).toBeCloseTo(0.001);
      expect(peakAt(answer, 1)).toBe(0);
    }
    await until(() => seen.decoded.length === 2);
    release();
    await until(() => ready.mock.calls.length === 2);
    const whole = store.get(longer(50), ready);
    expect(whole).not.toHaveProperty('partial');
    expect(peakAt(whole, 1)).toBeCloseTo(0.002);
    expect(seen.decoded).toEqual([0, 1]);
  });

  it('are shared by the clips of a file, apart for its tracks, and forgotten when unused', async () => {
    const store = new WaveformStore(() => null);
    const { seen, open } = fakeTrack();
    const ready = vi.fn();
    const [a, b, other] = [
      sourceOf(clipOf({ duration: 1000 }), open),
      sourceOf(clipOf({ inPoint: 1_800_000, duration: 1000 }), open),
      sourceOf(clipOf({ stream: 1, duration: 1000 }), open),
    ];
    expect(a.key).toBe(b.key);
    expect(a.key).not.toBe(other.key);
    for (const source of [a, b, other]) store.get(source, ready);
    await until(() => ready.mock.calls.length === 3);
    const kept = store.get(a, ready) as WavePeaks;
    expect((store.get(b, ready) as WavePeaks).peaks).toBe(kept.peaks);
    expect((store.get(other, ready) as WavePeaks).peaks).not.toBe(kept.peaks);
    store.keepOnly(new Set([a.key]));
    expect(store.get(b, ready)).not.toBeNull();
    expect(store.get(other, ready)).toBeNull();
    expect(seen.opened).toBe(3);
  });

  it('are forgotten when their clips leave the timeline, but not in the middle of a drag', () => {
    const store = new WaveformStore(() => null);
    const keepOnly = vi.spyOn(store, 'keepOnly');
    const layer = new WaveLayer(store, { songUrl: null, songOffsetMs: () => 0 }, () => {});
    const grid = { querySelectorAll: () => [] } as unknown as HTMLElement;
    const line = (clips: AudioClip[]) => ({ audio: [{ clips }] }) as unknown as EditTimeline;
    const span = { start: 0, end: 1000 };
    layer.draw(grid, line([]), 1, span, true);
    expect(keepOnly).not.toHaveBeenCalled();
    const clips = [clipOf(), clipOf({ duration: 500 }), clipOf({ stream: 1 })];
    layer.draw(grid, line(clips), 1, span);
    expect(keepOnly.mock.lastCall![0].size).toBe(2);
    layer.draw(grid, line([]), 1, span);
    expect(keepOnly.mock.lastCall![0].size).toBe(0);
  });

  it.each([60, -10, 0])('of the song are drawn where it is heard with an offset of %d ms', (ms) => {
    vi.stubGlobal('getComputedStyle', () => ({ color: '#fff' }));
    // The song has one sound, at 500 ms of its file, and the clip starts with the file.
    const peaks = new Float32Array(1000);
    peaks[500] = 1;
    const store = new WaveformStore(() => null);
    vi.spyOn(store, 'get').mockReturnValue({ binMs: 1, peaks, durationMs: 1000 });
    const heights: number[] = [];
    const canvas = {
      ...{ dataset: { waveClip: 'song', waveLength: '1000' }, style: {}, width: 0, height: 0 },
      getContext: () => ({
        clearRect() {},
        fillRect: (x: number, _y: number, _w: number, h: number) => (heights[x] = h),
      }),
    };
    const grid = { dataset: {}, querySelectorAll: () => [canvas] } as unknown as HTMLElement;
    const sound = { start: 0, gainDb: 0, fadeInMs: 0, fadeOutMs: 0, volume: [] };
    const song = {
      ...clipOf({ duration: 1000 }),
      ...sound,
      id: 'song',
      kind: 'song',
      speed: 'play',
    };
    const line = { clockRate: 1.5, video: [], audio: [{ clips: [song] }] };
    const layer = new WaveLayer(store, { songUrl: 'song', songOffsetMs: () => ms }, () => {});
    layer.draw(grid, line as unknown as EditTimeline, 1, { start: 0, end: 1000 });
    expect(heights.indexOf(Math.max(...heights))).toBe(Math.floor(500 / 1.5 - ms));
  });

  it('are none for a file without a sound that can be read, which is not asked again', async () => {
    const store = new WaveformStore(() => null);
    const open = vi.fn(async () => null);
    const ready = vi.fn();
    store.get(sourceOf(clipOf(), open), ready);
    await until(() => ready.mock.calls.length === 1);
    expect(store.get(sourceOf(clipOf({ duration: 500 }), open), ready)).toBe('failed');
    expect(open).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the content of the file changed', () => assetContentChanged('b'.repeat(64))],
    ['the store goes', (store: WaveformStore) => store.dispose()],
  ])('stop being made when %s', async (_when, end) => {
    const store = new WaveformStore(() => null);
    const { seen, open } = fakeTrack();
    const ready = vi.fn();
    store.get(sourceOf(clipOf({ duration: 3_000_000 }), open), ready);
    await until(() => seen.decoded.length > 0);
    const begun = seen.decoded.length;
    end(store);
    await until(() => seen.closed === 1);
    expect(seen.decoded).toHaveLength(begun);
    expect(ready).not.toHaveBeenCalled();
  });

  it('are made anew of a file whose content changed', async () => {
    const store = new WaveformStore(() => null);
    const { seen, open } = fakeTrack();
    const ready = vi.fn();
    const source = sourceOf(clipOf({ duration: 1000 }), open);
    store.get(source, ready);
    await until(() => ready.mock.calls.length === 1);
    assetContentChanged('b'.repeat(64));
    expect(store.get(source, ready)).toBeNull();
    await until(() => ready.mock.calls.length === 2);
    expect(seen).toMatchObject({ opened: 2, decoded: [0, 0] });
  });

  describe('of a file that cannot be read for a while', () => {
    const LATER_MS = 6000;
    const setUp = (bad: ReadonlySet<number>) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { seen, open } = fakeTrack(async () => {
        await nextTurn();
        if (bad.has(seen.decoded.at(-1)!)) throw new Error('read');
      });
      const clock = { ms: 0 };
      const file = { gone: false, tried: 0 };
      const track = new TrackPeaks(
        async () => {
          file.tried++;
          if (file.gone) throw new Error('gone');
          return open();
        },
        () => clock.ms,
      );
      let draws = 0;
      const clips: ShownRange[] = [];
      const answers = (): WaveAnswer[] => clips.map((clip) => track.ask(clip, draw));
      const draw = (): void => {
        draws++;
        answers();
      };
      const settled = async (): Promise<void> => {
        await until(() => seen.closed === seen.opened);
        await quietFor(50);
      };
      return { seen, clock, file, clips, answers, draw, settled, warn, draws: () => draws };
    };
    const windowAt = (w: number): ShownRange => ({
      inPoint: w * WINDOW_MS + 10,
      duration: 1000,
      loop: false,
    });
    afterEach(() => void vi.restoreAllMocks());

    it('skip the part that fails, make the others, and read it again only after some seconds', async () => {
      const bad = new Set([1]);
      const { seen, clock, clips, answers, draw, settled, warn, draws } = setUp(bad);
      const both = { ...windowAt(0), duration: 2 * WINDOW_MS - 1000 };
      clips.push(windowAt(1), windowAt(5), both);
      draw();
      await settled();
      const [failed, other, partial] = answers();
      expect(failed).toBe('failed');
      expect(peakAt(other!, 5)).toBeCloseTo(0.006);
      expect(partial).toMatchObject({ partial: true });
      expect(peakAt(partial!, 0)).toBeCloseTo(0.001);
      expect(seen.decoded.filter((w) => w === 1)).toHaveLength(1);
      const { opened } = seen;
      for (let i = 0; i < 60; i++) draw();
      await settled();
      expect(seen.opened).toBe(opened);
      expect(warn).toHaveBeenCalledTimes(1);
      clock.ms += LATER_MS;
      const before = draws();
      expect(answers()[0]).toBe('failed');
      await settled();
      expect(seen.decoded.filter((w) => w === 1)).toHaveLength(2);
      expect(seen.opened).toBe(opened + 1);
      expect(draws()).toBe(before);
      bad.clear();
      clock.ms += LATER_MS;
      draw();
      await settled();
      expect(peakAt(answers()[0]!, 1)).toBeCloseTo(0.002);
      expect(answers()[2]).not.toHaveProperty('partial');
    });

    it.each([false, true])(
      'get them once it can be opened (a part of it was read before: %s)',
      async (known) => {
        const { clock, file, clips, answers, draw, settled, draws } = setUp(new Set());
        if (known) {
          clips.push(windowAt(0));
          draw();
          await settled();
        }
        file.gone = true;
        clips.push(windowAt(3));
        draw();
        await until(() => answers().at(-1) === 'failed');
        const { tried } = file;
        for (let i = 0; i < 60; i++) draw();
        await settled();
        expect(file.tried).toBe(tried);
        clock.ms += LATER_MS;
        const before = draws();
        answers();
        await settled();
        expect([file.tried, draws()]).toEqual([tried + 1, before]);
        file.gone = false;
        clock.ms += LATER_MS;
        draw();
        await settled();
        expect(peakAt(answers().at(-1)!, 3)).toBeCloseTo(0.004);
      },
    );
  });
});
