/** Saving the frame at the playhead: its name, where the picture goes, and what the user is told. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssetInfo } from '@ord/core';
import type { StudioProject } from '../src/project/project.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import type { ToastOptions } from '../src/ui/toast.ts';
import { until } from '../../../test-support/timing.ts';
import { newState, newTimeline } from './project-fixtures.ts';

const calls: { png: Uint8Array; name: string }[] = [];
let added = 0;
let answer: (name: string) => Promise<AssetInfo>;
vi.mock('../src/ipc.ts', async (original) => ({
  ...(await original<typeof import('../src/ipc.ts')>()),
  call: async (channel: string, request: { png: Uint8Array; name: string }) => {
    expect(channel).toBe('assets.addPicture');
    calls.push(request);
    return answer(request.name);
  },
}));

const { FrameSaver, frameName } = await import('../src/studio/monitor/save-frame.ts');

const PNG = new Uint8Array([1]);
const info = (name: string, sha = (++added).toString(16).padStart(64, '0')): AssetInfo => ({
  sha256: sha,
  type: 'png',
  name,
  bytes: 1,
  durationMs: null,
  lastUsedMs: 0,
});

interface Told {
  readonly message: string;
  readonly kind: string | undefined;
  readonly options: ToastOptions | undefined;
}

function saver(png: () => Promise<Uint8Array | null> = async () => PNG) {
  const state = newState({
    timeline: newTimeline(),
    inOut: { in: null, out: null },
    media: [],
  } as unknown as StudioProject) as StudioState;
  const told: Told[] = [];
  const log: string[] = [];
  const used: unknown[] = [];
  const saving = new FrameSaver({
    state,
    title: () => 'Song',
    draw: () => ({ ms: 62_345, png: png() }),
    busy: (on) => log.push(on ? 'busy' : 'ready'),
    arrived: (sha256) => log.push(`arrived ${sha256.slice(-1)}`),
    use: (picture) => used.push(picture),
    toast: (message, kind, options) => told.push({ message, kind, options }),
  });
  return { state, told, log, used, saving };
}

beforeEach(() => {
  calls.length = 0;
  added = 0;
  answer = async (name) => info(name);
});
afterEach(() => vi.restoreAllMocks());

describe('the name of a saved frame', () => {
  it.each([
    [0, 'Song', '0m00-000 Song.png'],
    [62_345, 'Song', '1m02-345 Song.png'],
    [59_999.7, 'Song', '1m00-000 Song.png'],
    [3_725_004, 'A/B: "C"?', '62m05-004 AB C.png'],
    [1000, '  ', '0m01-000.png'],
  ])('of %d ms of “%s” is %s', (ms, title, name) => {
    expect(frameName(ms, title, [])).toBe(name);
  });

  it('gets a number when the project has a file of that name', () => {
    const taken = ['1m02-345 Song.png', '1m02-345 Song (2).png'];
    expect(frameName(62_345, 'Song', taken)).toBe('1m02-345 Song (3).png');
  });

  it('fits what a file name may be', () => {
    const name = frameName(0, '😀'.repeat(300), []);
    expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(255);
    expect(name).toMatch(/^0m00-000 (😀)+\.png$/u);
  });
});

describe('saving a frame', () => {
  it('puts the picture in the project’s media and offers it to the thumbnail', async () => {
    const { state, told, log, used, saving } = saver();
    await saving.save();
    expect(calls).toEqual([{ png: PNG, name: '1m02-345 Song.png' }]);
    expect(state.project.media).toMatchObject([{ type: 'png', name: '1m02-345 Song.png' }]);
    expect(log).toEqual(['busy', 'arrived 1', 'ready']);
    expect(told).toMatchObject([{ message: 'Frame saved to Media', kind: 'success' }]);
    const action = told[0]!.options!.action!;
    expect(action.label).toBe('Use in thumbnail');
    action.run();
    expect(used).toEqual(state.project.media);
  });

  it('saves one frame at a time', async () => {
    const { saving, log } = saver();
    const first = saving.save();
    await saving.save();
    await first;
    expect(calls).toHaveLength(1);
    await saving.save();
    expect(calls.map((entry) => entry.name)).toEqual([
      '1m02-345 Song.png',
      '1m02-345 Song (2).png',
    ]);
    expect(log.filter((entry) => entry === 'ready')).toHaveLength(2);
  });

  it('says why it could not, and can be asked again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let fails = true;
    const { state, told, saving, log } = saver(async () => {
      if (fails) throw new Error('A picture is missing.');
      return PNG;
    });
    await saving.save();
    expect(told).toMatchObject([
      { message: 'The frame could not be saved: A picture is missing.', kind: 'error' },
    ]);
    expect(state.project.media).toEqual([]);
    expect(log.at(-1)).toBe('ready');
    fails = false;
    await saving.save();
    expect(state.project.media).toHaveLength(1);
  });

  it('leaves another version alone that was opened meanwhile, and its thumbnail', async () => {
    let finish!: () => void;
    answer = (name) => new Promise((resolve) => (finish = () => resolve(info(name))));
    const { state, told, saving, used } = saver();
    const saved = saving.save();
    await until(() => calls.length > 0);
    state.reset({ ...state.project });
    finish();
    await saved;
    expect(state.project.media).toEqual([]);
    expect(told).toMatchObject([{ kind: 'warning' }]);

    answer = async (name) => info(name);
    await saving.save();
    const { action } = told.at(-1)!.options!;
    state.reset({ ...state.project });
    action!.run();
    expect(used).toEqual([]);
  });

  it('says nothing once the studio was left', async () => {
    const { state, told, saving } = saver(async () => {
      state.close();
      return null;
    });
    await saving.save();
    expect(told).toEqual([]);
    expect(calls).toEqual([]);
  });
});
