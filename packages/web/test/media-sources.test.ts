/**
 * What `mixMediaOf` does with a media file whose sound cannot be played: it says so (`problems`)
 * when this computer cannot decode the codec, and a window the decoder gives in another shape
 * fails the read as a `MediaSoundError` (a sentence for the user), not as silence.
 */
import { defaultLayout } from '@ord/core';
import { describe, expect, it, vi } from 'vitest';
import { MediaSoundError, mixMediaOf } from '../src/export/audio/media-sources.ts';
import type { MediaCue } from '../src/export/audio/mix-types.ts';
import { newTimeline } from './project-fixtures.ts';

const state = vi.hoisted(() => ({
  problem: null as string | null,
  windowFails: false,
}));

vi.mock('../src/render/media/media-file.ts', () => ({
  MediaFile: {
    open: async () => ({
      header: {
        video: null,
        sounds: [
          {
            sampleRate: 48_000,
            channels: 2,
            outputFrames: 100_000,
            primingFrames: 0,
          },
          {
            sampleRate: 44_100,
            channels: 1,
            outputFrames: 88_200,
            primingFrames: 0,
          },
        ],
      },
      close: () => {},
    }),
  },
}));
vi.mock('../src/render/media/sound-windows.ts', () => ({
  soundProblem: async () => state.problem,
  SoundWindows: class {
    endFrame = 100_000;
    constructor(_file: unknown, stream: number) {
      if (stream === 1) this.endFrame = 88_200;
    }
    async window(): Promise<never> {
      if (state.windowFails) throw new Error('The sound decodes to 1 channels at 24000 Hz.');
      throw new Error('not asked');
    }
    note(): void {}
    close(): void {}
  },
}));

const HASH = 'a'.repeat(64);

function job(clip: Record<string, unknown> = {}) {
  const timeline = newTimeline(defaultLayout());
  timeline.audio = [
    {
      id: 't',
      muted: false,
      clips: [
        {
          id: 'c',
          kind: 'media',
          stream: 0,
          disabled: false,
          source: { kind: 'asset', asset: { sha256: HASH, type: 'mp4', name: 'v.mp4' } },
          ...clip,
        },
      ],
    },
  ] as never;
  return { timeline, look: { layout: defaultLayout(), assets: [] } };
}

const cue: MediaCue = {
  at: 0,
  duration: 1000,
  sample: `ord://asset/${HASH}`,
  from: 0,
  speed: 1,
  keepPitch: true,
  level: { constant: 1, curves: [] },
};

describe('the sound of a media file that cannot be played', () => {
  it('is reported when this computer cannot decode its codec, and left out of the mix', async () => {
    state.problem = 'This computer cannot decode the sound.';
    state.windowFails = false;
    const media = await mixMediaOf(job() as never, new Set());
    expect(media.problems).toEqual(['This computer cannot decode the sound.']);
    expect(media.sounds.size).toBe(0);
  });

  it('fails the read of a window as a sentence for the user', async () => {
    state.problem = null;
    state.windowFails = true;
    const media = await mixMediaOf(job() as never, new Set());
    expect(media.problems).toEqual([]);
    const read = media.ready([{ plan: { media: [cue] }, from: 0, to: 1000 }]);
    await expect(read).rejects.toBeInstanceOf(MediaSoundError);
    await expect(read).rejects.toThrow('The sound decodes to 1 channels at 24000 Hz.');
  });

  it('opens each sound track a clip plays on its own, the first under the plain key', async () => {
    state.problem = null;
    state.windowFails = false;
    const media = await mixMediaOf(job({ stream: 1, streams: [1, 0] }) as never, new Set());
    expect([...media.sounds.keys()].sort()).toEqual([
      `ord://asset/${HASH}`,
      `ord://asset/${HASH}#1`,
    ]);
    expect(media.sounds.get(`ord://asset/${HASH}#1`)).toMatchObject({
      sampleRate: 44_100,
      channelCount: 1,
    });
    expect(media.sounds.get(`ord://asset/${HASH}`)).toMatchObject({
      sampleRate: 48_000,
      channelCount: 2,
    });
    expect([...media.files.keys()].sort()).toEqual([HASH, `${HASH}:1`]);
    // A track the file does not have is silent.
    const none = await mixMediaOf(job({ stream: 5 }) as never, new Set());
    expect(none.sounds.size).toBe(0);
  });
});
