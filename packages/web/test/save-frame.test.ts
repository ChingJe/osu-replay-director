/** Saving the frame at the playhead: its name, where the picture goes, and what the user is told. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_ASSETS } from '@ord/core';
import type { AssetInfo } from '@ord/core';
import type { StudioProject } from '../src/project/project.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import type { FramePicture } from '../src/studio/preview/frame-picture.ts';
import { LONG_NOTICE_MS } from '../src/ui/long-notice.ts';
import type { ToastOptions } from '../src/ui/toast.ts';
import { until } from '../../../test-support/timing.ts';
import { installFakeDom } from './fake-dom.ts';
import { newState, newTimeline } from './project-fixtures.ts';

const calls: { png: Uint8Array; name: string }[] = [];
let added = 0;
let shown = true;
let ready = true;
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

const PICTURE: FramePicture = { png: PNG, warnings: [] };

function saver(picture: () => Promise<FramePicture | null> = async () => PICTURE) {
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
    shown: () => shown,
    title: () => 'Song',
    draw: () => (!ready ? null : { ms: 62_345, picture: picture() }),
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
  shown = true;
  ready = true;
  installFakeDom();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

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

  it('says that the preview is not ready yet', async () => {
    ready = false;
    const { told, log, saving } = saver();
    await saving.save();
    expect(told).toMatchObject([
      { message: 'The preview is not ready yet. Save the frame in a moment.' },
    ]);
    expect(log).toEqual([]);
  });

  it('does nothing while the video is not shown, or behind a dialog', async () => {
    const { told, saving } = saver();
    shown = false;
    await saving.save();
    shown = true;
    const dialog = document.createElement('dialog');
    document.body.append(dialog);
    dialog.showModal();
    await saving.save();
    expect(calls).toEqual([]);
    expect(told).toEqual([]);
    dialog.close();
    await saving.save();
    expect(calls).toHaveLength(1);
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
      return PICTURE;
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

  it('tells what the frame is drawn without in the notice that offers it to the thumbnail', async () => {
    const warnings = ['a.png is missing.', 'Combo (style Heavy) is not drawn in this frame: x.'];
    const { told, saving, used, state } = saver(async () => ({ png: PNG, warnings }));
    await saving.save();
    expect(told).toEqual([
      {
        message:
          'Frame saved to Media. a.png is missing. Combo (style Heavy) is not drawn in this frame: x.',
        kind: 'warning',
        options: expect.objectContaining({ inPage: true, durationMs: LONG_NOTICE_MS }),
      },
    ]);
    const { action } = told[0]!.options!;
    expect(action!.label).toBe('Use in thumbnail');
    action!.run();
    expect(used).toEqual(state.project.media);
  });

  it('counts what the notice leaves out of a long list', async () => {
    const warnings = ['One.', 'Two.', 'Three.', 'Four.', 'Five.'];
    const { told, saving } = saver(async () => ({ png: PNG, warnings }));
    await saving.save();
    expect(told.map(({ message }) => message)).toEqual([
      'Frame saved to Media. One. Two. Three. And 2 more.',
    ]);
  });

  it('says so when the preview changed while the frame was drawn', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { told, saving } = saver(async () => null);
    await saving.save();
    expect(calls).toEqual([]);
    expect(told).toMatchObject([
      {
        message: 'The frame could not be saved: The preview changed. Save the frame again.',
        kind: 'error',
      },
    ]);
  });

  it('offers nothing when the project’s list of media is full', async () => {
    const { state, told, saving } = saver();
    const media = Array.from({ length: MAX_ASSETS }, (_, at) => ({
      sha256: `f${at}`.padStart(64, '0'),
      type: 'png' as const,
      name: `${at}.png`,
    }));
    state.reset({ ...state.project, media });
    await saving.save();
    expect(state.project.media).toHaveLength(MAX_ASSETS);
    expect(told).toHaveLength(1);
    expect(told[0]!.message).not.toContain('Frame saved');
  });

  it('says nothing of a failure that comes after the studio was left', async () => {
    const { state, told, saving } = saver(async () => {
      state.close();
      throw new Error('gone');
    });
    await saving.save();
    expect(told).toEqual([]);
  });

  it('says nothing of a picture that comes after the studio was left', async () => {
    const { state, told, saving } = saver(async () => {
      state.close();
      return PICTURE;
    });
    await saving.save();
    expect(told).toEqual([]);
    expect(calls).toEqual([]);
  });
});
