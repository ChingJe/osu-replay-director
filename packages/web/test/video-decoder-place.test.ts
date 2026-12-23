// Where a video is decoded: the player's in a worker, an export's in the page.
import { Texture } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { nextTurn, until } from '../../../test-support/timing.ts';
import { makeMp4 } from '../../../test-support/videos.ts';
import { AssetMedia } from '../src/render/media/asset-media.ts';
import type { PictureDecoder } from '../src/render/media/asset-media.ts';
import type { CodecFactory } from '../src/render/media/track-decoder.ts';
import { fakeCodec } from './fake-video-codec.ts';
import { openMemoryFile } from './media-memory.ts';
import { needs } from './media-needs.ts';

const HASH = 'e'.repeat(64);
const FRAME_MS = 40;
const FILE = makeMp4({
  samples: Array.from({ length: 24 }, (_, i) => ({
    size: 8,
    duration: FRAME_MS,
    offset: 0,
    key: i % 12 === 0,
  })),
  width: 16,
  height: 8,
});

const NO_PICTURES: PictureDecoder = {
  fetch: async () => null,
  still: async () => Texture.EMPTY,
  animation: async () => ({ count: 0, frame: async () => Texture.EMPTY, close: () => {} }),
};

const timeOf = (frame: number): number => frame * FRAME_MS + 5;

/** Media whose decoders are fakes; `made` says where each was opened. */
function setUp(worker?: CodecFactory, picture: (frame: number) => Promise<void> = async () => {}) {
  const made: string[] = [];
  const inPage = fakeCodec();
  const inWorker = fakeCodec();
  const media = new AssetMedia(NO_PICTURES, 1024 * 1024, {
    open: () => openMemoryFile(FILE),
    unsupported: async () => null,
    codec: () => (callbacks) => {
      made.push('page');
      return inPage.factory(callbacks);
    },
    playerCodec: () => (callbacks) => {
      made.push('worker');
      return (worker ?? inWorker.factory)(callbacks);
    },
    texture: async (frame) => {
      const texture = new Texture({ label: String(frame.timestamp) });
      await picture(frame.timestamp);
      frame.close();
      return texture;
    },
  });
  return { media, made, inPage, inWorker };
}

async function play(media: AssetMedia) {
  const video = media.useVideo(HASH, false);
  await video.loaded;
  const shown = (frame: number): string | undefined =>
    video.textureAt(timeOf(frame), false)?.label ?? undefined;
  return { video, shown };
}

describe('the decoder of a video', () => {
  it('is in a worker for the player, for the exact frames of a paused preview too', async () => {
    const { media, made } = setUp();
    const { video, shown } = await play(media);
    await until(() => shown(3) === '3');
    await media.prepare(needs(HASH, [timeOf(15)]));
    expect(shown(15)).toBe('15');
    expect(made).toEqual(['worker']);
    media.releaseVideo(video, false);
  });

  it('is in the page for an export', async () => {
    const { media, made } = setUp();
    const release = await media.load([{ sha256: HASH, type: 'mp4', name: 'clip.mp4' }]);
    const { video, shown } = await play(media);
    await media.prepare(needs(HASH, [timeOf(3)]));
    expect(shown(3)).toBe('3');
    expect(made).toEqual(['page']);
    media.releaseVideo(video, false);
    release();
  });
});

describe('a worker that cannot decode', () => {
  const idle: ReturnType<CodecFactory> = {
    decodeQueueSize: 0,
    configure: () => {},
    decode: () => {},
    flush: async () => {},
    reset: () => {},
    close: () => {},
  };

  it.each<[string, CodecFactory]>([
    [
      'cannot be made',
      () => {
        throw new Error('No worker.');
      },
    ],
    [
      'breaks before anything is sent to it',
      ({ error }) => {
        queueMicrotask(() => error(new Error('No script.')));
        return idle;
      },
    ],
    [
      'breaks while the first samples are read',
      ({ error }) => ({
        ...idle,
        configure: () => queueMicrotask(() => error(new Error('No script.'))),
      }),
    ],
    [
      'fails at its first frame',
      ({ error }) => ({ ...idle, decode: () => void setTimeout(() => error(new Error('No.')), 0) }),
    ],
  ])('is replaced by the page when it %s', async (_, worker) => {
    const { media, made } = setUp(worker);
    const { video, shown } = await play(media);
    await until(() => shown(3) === '3');
    expect(video.status).toBe('ready');
    expect(made).toEqual(['worker', 'page']);
    // A decoder closed for memory is opened again in the page, too.
    await until(() => media.releaseDecoders() === 1);
    await until(() => shown(20) === '20');
    expect(made).toEqual(['worker', 'page', 'page']);
    media.releaseVideo(video, false);
  });

  it('fails the video when it had given frames', async () => {
    const { media, made, inWorker } = setUp();
    inWorker.failOn(15);
    const { video, shown } = await play(media);
    await until(() => shown(3) === '3');
    await until(() => {
      shown(15);
      return video.status === 'failed';
    });
    expect(made).toEqual(['worker']);
    media.releaseVideo(video, false);
  });

  it('fails the video when the page cannot decode it either', async () => {
    const { media, made, inPage, inWorker } = setUp();
    inWorker.failOn(0);
    inPage.failOn(0);
    const { video, shown } = await play(media);
    await until(() => {
      shown(0);
      return video.status === 'failed';
    });
    expect(video.problem).toBe('The frame is damaged.');
    expect(made).toEqual(['worker', 'page']);
    media.releaseVideo(video, false);
  });
});

describe('the frames a video is given', () => {
  it('are closed when their picture is being made already', async () => {
    const waiting: (() => void)[] = [];
    // The pictures of the frames after 13 take until the test lets them.
    const { media, inWorker } = setUp(undefined, (frame) =>
      frame > 13 ? new Promise((resolve) => waiting.push(resolve)) : Promise.resolve(),
    );
    const { video } = await play(media);
    await media.prepare(needs(HASH, [timeOf(13)]));
    await until(() => waiting.length > 0);
    // Decoded again from the key frame, frame 14 comes out once more.
    await media.prepare(needs(HASH, [timeOf(12)]));
    await until(inWorker.idle);
    expect(inWorker.open).toBe(waiting.length);
    for (const go of waiting) go();
    await until(() => inWorker.open === 0);
    media.releaseVideo(video, false);
  });

  it('are closed when they come after the video was let go', async () => {
    const callbacks: Parameters<CodecFactory>[0][] = [];
    const { media } = setUp((given) => {
      callbacks.push(given);
      return {
        decodeQueueSize: 0,
        configure: () => {},
        decode: () => {},
        flush: async () => {},
        reset: () => {},
        close: () => {},
      };
    });
    const { video, shown } = await play(media);
    await until(() => {
      shown(0);
      return callbacks.length > 0;
    });
    await nextTurn();
    media.releaseVideo(video, false);
    const close = vi.fn();
    callbacks[0]!.output({ timestamp: 0, close });
    expect(close).toHaveBeenCalledOnce();
  });
});
