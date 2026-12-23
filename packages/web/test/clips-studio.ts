/** Several clips of one video on the screen, with made-up decoders that a test drives chunk by chunk. */
import { Texture } from 'pixi.js';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import { nextTurn } from '../../../test-support/timing.ts';
import { makeMp4 } from '../../../test-support/videos.ts';
import { AssetMedia } from '../src/render/media/asset-media.ts';
import type { MediaNeed, PictureDecoder } from '../src/render/media/asset-media.ts';
import { DecoderPool } from '../src/render/media/decoder-pool.ts';
import { DECODER_BYTES_PER_PIXEL } from '../src/render/media/video-clip.ts';
import { handCodec } from './hand-video-codec.ts';
import { openMemoryFile } from './media-memory.ts';

const FRAME_MS = 20;
const FRAMES = 1000;
/** A key frame every second. */
const GROUP = 50;
export const HASH = 'e'.repeat(64);
const WIDTH = 16;
const HEIGHT = 8;
const DECODER_BYTES = WIDTH * HEIGHT * DECODER_BYTES_PER_PIXEL;
export const FRAME_BYTES = WIDTH * HEIGHT * 4;

const FILE = makeMp4({
  samples: Array.from({ length: FRAMES }, (_, i) => ({
    size: 8,
    duration: FRAME_MS,
    offset: 0,
    key: i % GROUP === 0,
  })),
  width: WIDTH,
  height: HEIGHT,
});

const NO_PICTURES: PictureDecoder = {
  fetch: async () => null,
  still: async () => Texture.EMPTY,
  animation: async () => ({ count: 0, frame: async () => Texture.EMPTY, close: () => {} }),
};

/** What a turn of the event loop takes on the clock of `tickByTurns`, ms. */
const TURN_MS = 4;

/** For each test of the file: the time goes on with the turns, so that a slow machine is never late. */
export function tickByTurns(): void {
  let stop = (): void => {};
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['performance'] });
    let ticking = true;
    stop = () => {
      ticking = false;
    };
    void (async () => {
      while (ticking) {
        vi.advanceTimersByTime(TURN_MS);
        await nextTurn();
      }
    })();
  });
  afterEach(() => {
    stop();
    vi.useRealTimers();
  });
}

/** The frame of the file each clip on the screen is at, by clip. */
export type Clocks = Readonly<Record<string, number>>;

export async function openStudio({ decoders = 12, frames = 48 } = {}) {
  const codec = handCodec();
  const room = { decoders };
  const pool = new DecoderPool(() => room.decoders * DECODER_BYTES, 0);
  const media = new AssetMedia(
    NO_PICTURES,
    frames * FRAME_BYTES,
    {
      open: () => openMemoryFile(FILE),
      unsupported: async () => null,
      codec: () => codec.factory,
      texture: async (frame) => {
        const texture = new Texture({ label: String(frame.timestamp) });
        frame.close();
        await nextTurn();
        return texture;
      },
    },
    pool,
  );
  const video = media.useVideo(HASH, false);
  await video.loaded;
  await video.warm([0], false);
  const needsOf = (clocks: Clocks): MediaNeed[] =>
    Object.entries(clocks).map(([clip, frame]) => ({
      clip,
      file: HASH,
      loop: false,
      time: Math.floor(frame) * FRAME_MS + 5,
    }));
  /** Draws a picture of the clips: the frame each shows, null for none. */
  const draw = (clocks: Clocks): Record<string, number | null> => {
    const needs = needsOf(clocks);
    media.onScreen(needs);
    return Object.fromEntries(
      needs.map(({ clip, time }) => {
        const texture = video.textureAt(time, false, clip);
        return [clip, texture === null ? null : Number(texture.label)];
      }),
    );
  };
  const work = async (steps: number): Promise<void> => {
    for (let i = 0; i < steps; i++) {
      codec.step();
      await nextTurn();
    }
  };
  /** Draws `clocks`, standing still, until each clip shows its own frame; what was shown before. */
  const settle = async (clocks: Clocks) => {
    const seen: Record<string, number | null>[] = [];
    for (let turn = 0; turn < 3000; turn++) {
      const shown = draw(clocks);
      if (Object.entries(clocks).every(([clip, frame]) => shown[clip] === frame)) return seen;
      seen.push(shown);
      await work(1);
    }
    throw new Error(`Not there after 3000 turns; shown: ${JSON.stringify(seen.at(-1))}`);
  };
  /** Plays `count` pictures on from `clocks`, `steps` chunks of each decoder between two; what each showed, with its clock. */
  const play = async (clocks: Clocks, count: number, steps: number) => {
    const pictures: { clocks: Clocks; shown: Record<string, number | null> }[] = [];
    for (let n = 1; n <= count; n++) {
      const now = Object.fromEntries(Object.entries(clocks).map(([clip, at]) => [clip, at + n]));
      pictures.push({ clocks: now, shown: draw(now) });
      await work(steps);
    }
    return pictures;
  };
  /** Draws the pictures of an exact, paused preview. */
  const exact = async (clocks: Clocks): Promise<Record<string, number | null>> => {
    media.onScreen(needsOf(clocks));
    let ready = false;
    const prepared = media.prepare(needsOf(clocks)).then(() => {
      ready = true;
    });
    for (let turn = 0; turn < 3000 && !ready; turn++) await work(1);
    await prepared;
    return draw(clocks);
  };
  const close = async (): Promise<void> => {
    media.releaseVideo(video, false);
    while (codec.step()) await nextTurn();
    await nextTurn();
    expect(codec.open.size).toBe(0);
    expect(codec.decoders.size).toBe(0);
    expect(media.decoderBytes).toBe(0);
    expect(media.frameBytes).toBe(0);
  };
  return { codec, room, media, video, needsOf, draw, work, settle, play, exact, close };
}
