// Several clips of one video file on the screen at once: each shows its own place in the file,
// whatever the others do, with the decoders the memory has room for.
import { Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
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
const HASH = 'e'.repeat(64);
const WIDTH = 16;
const HEIGHT = 8;
const DECODER_BYTES = WIDTH * HEIGHT * DECODER_BYTES_PER_PIXEL;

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

/** The frame of the file each clip on the screen is at, by clip. */
type Clocks = Readonly<Record<string, number>>;

async function openStudio({ decoders = 12, frames = 48 } = {}) {
  const codec = handCodec();
  const room = { decoders };
  const pool = new DecoderPool(() => room.decoders * DECODER_BYTES, 0);
  const media = new AssetMedia(
    NO_PICTURES,
    frames * WIDTH * HEIGHT * 4,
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

type Pictures = Awaited<ReturnType<Awaited<ReturnType<typeof openStudio>>['play']>>;

const shownBy = (pictures: Pictures, clip: string): (number | null)[] =>
  pictures.map(({ shown }) => shown[clip]!);

/** How far each picture of `clip` is behind its clock, frames. */
const lateness = (pictures: Pictures, clip: string): number[] =>
  pictures.map(({ clocks, shown }) => clocks[clip]! - shown[clip]!);

const steps = (frames: (number | null)[]): number[] =>
  frames.slice(1).map((frame, i) => frame! - frames[i]!);

/** A clip that starts to play decodes a few frames again first: that long it may be late, pictures. */
const START = 30;

/** Expects each of `clips` to show its own frame in every picture after the start. */
function onTime(pictures: Pictures, clips: readonly string[]): void {
  for (const clip of clips) {
    const late = lateness(pictures, clip);
    expect(Math.min(...late), clip).toBeGreaterThanOrEqual(0);
    expect(Math.max(...late.slice(START)), clip).toBe(0);
  }
}

describe('two clips of one video at different places', () => {
  it.each([
    ['0.8 s', 40],
    ['0.1 s', 5],
    ['10 s', 500],
  ])('each play their own frames, %s apart', async (_, apart) => {
    const { settle, play, close } = await openStudio();
    const start = { a: 110, b: 110 + apart };
    await settle(start);
    const pictures = await play(start, 200, 2);
    onTime(pictures, ['a', 'b']);
    await close();
  });

  it('never go back nor to the other clip when the decoders cannot keep up', async () => {
    const { settle, play, close } = await openStudio();
    const start = { a: 110, b: 150 };
    await settle(start);
    // Two pictures drawn for each frame a decoder gives.
    const pictures: Pictures = [];
    let at: Clocks = start;
    for (let round = 0; round < 60; round++) {
      pictures.push(...(await play(at, 2, 1)));
      at = pictures.at(-1)!.clocks;
    }
    for (const clip of ['a', 'b']) {
      expect(Math.min(...steps(shownBy(pictures, clip)))).toBeGreaterThanOrEqual(0);
      expect(Math.min(...lateness(pictures, clip))).toBeGreaterThanOrEqual(0);
      expect(shownBy(pictures, clip).at(-1)).toBeGreaterThan(start[clip as 'a' | 'b'] + 40);
    }
    // Once the clock stands, each gets to its own frame.
    await settle(at);
    await close();
  });

  it('jump together, each holding its own frame until its new one is there', async () => {
    const { settle, close } = await openStudio();
    await settle({ a: 110, b: 150 });
    const seen = await settle({ a: 640, b: 680 });
    expect(seen.length).toBeGreaterThan(1);
    expect(seen.filter(({ a }) => a !== 110 && a !== 640)).toEqual([]);
    expect(seen.filter(({ b }) => b !== 150 && b !== 680)).toEqual([]);
    await close();
  });

  it('step one frame at a time, forward and back, on the frame of the time', async () => {
    const { exact, close } = await openStudio();
    for (const at of [300, 301, 302, 301, 300, 299, 298, 250, 249]) {
      expect(await exact({ a: at, b: at + 40 })).toEqual({ a: at, b: at + 40 });
    }
    await close();
  });

  it('go at speeds of their own, one looping back, one passing the other', async () => {
    const { settle, draw, work, close } = await openStudio();
    await settle({ a: 100, b: 130, c: 400 });
    const wrong: number[] = [];
    for (let n = 1; n <= 120; n++) {
      const clocks = { a: 100 + 2 * n, b: 130 + n, c: 400 + (n % 30) };
      const shown = draw(clocks);
      if (shown.a !== clocks.a || shown.b !== clocks.b) wrong.push(n);
      expect(shown.c).toBeGreaterThanOrEqual(400);
      expect(shown.c).toBeLessThan(430);
      await work(4);
    }
    expect(wrong.filter((n) => n > START)).toEqual([]);
    await close();
  });
});

describe('the decoders of the clips of one video', () => {
  it('is one for one clip, through a cut, a split and a jump', async () => {
    const { codec, media, settle, play, draw, close } = await openStudio();
    await settle({ a: 110 });
    await play({ a: 110 }, 40, 2);
    const { resets } = codec;
    // The clip after the split goes on with the next frame.
    const split = await play({ b: 150 }, 40, 2);
    expect(lateness(split, 'b')).toEqual(new Array(40).fill(0));
    expect(codec.resets).toBe(resets);
    // A cut to another place: the picture stands until the first frame there, as after a jump.
    expect(draw({ c: 610 })).toEqual({ c: 190 });
    const seen = await settle({ c: 610 });
    expect(new Set(seen.map(({ c }) => c))).toEqual(new Set([190]));
    expect(codec.made).toBe(1);
    expect(media.openDecoders).toBe(1);
    await close();
  });

  it('is one for clips at the same time, which part without losing their picture', async () => {
    const { codec, media, settle, play, draw, close } = await openStudio();
    await settle({ a: 110, mirrored: 110 });
    const together = await play({ a: 110, mirrored: 110 }, 100, 2);
    onTime(together, ['a', 'mirrored']);
    expect(shownBy(together, 'mirrored')).toEqual(shownBy(together, 'a'));
    expect(codec.made).toBe(1);
    expect(draw({ a: 211, mirrored: 600 })).toEqual({ a: 211, mirrored: 210 });
    await settle({ a: 211, mirrored: 600 });
    expect(media.openDecoders).toBe(2);
    await close();
  });

  it('are shared again by clips brought to the same time', async () => {
    const { media, settle, play, close } = await openStudio();
    await settle({ a: 110, b: 150 });
    expect(media.openDecoders).toBe(2);
    await settle({ a: 300, b: 300 });
    await play({ a: 300, b: 300 }, 20, 2);
    expect(media.openDecoders).toBe(1);
    await close();
  });

  it('are given back when a clip leaves the screen, and all but one when every clip does', async () => {
    const { media, settle, work, close } = await openStudio();
    await settle({ a: 110, b: 310, c: 510 });
    expect(media.openDecoders).toBe(3);
    await settle({ a: 111, c: 511 });
    await work(10);
    expect(media.openDecoders).toBe(2);
    media.onScreen([]);
    await work(10);
    expect(media.openDecoders).toBe(1);
    await close();
  });

  it('are given back by a clip that leaves in the middle of a decode, whose video goes on', async () => {
    const { media, video, draw, work, settle, close } = await openStudio();
    await settle({ a: 110, b: 150 });
    draw({ a: 111, b: 649 });
    await work(3);
    draw({ a: 112 });
    await work(10);
    expect(media.openDecoders).toBe(1);
    await settle({ a: 130 });
    expect(video.status).toBe('ready');
    await close();
  });

  it('stay within their share: the clips past it take turns and all get to their frame', async () => {
    const { codec, media, settle, play, exact, close } = await openStudio({ decoders: 3 });
    const places = Object.fromEntries(
      Array.from({ length: 8 }, (_, i) => [`clip ${i}`, 60 + i * 110]),
    );
    await settle(places);
    expect(media.openDecoders).toBe(3);
    const pictures = await play(places, 60, 10);
    for (const clip of Object.keys(places)) {
      const shown = shownBy(pictures, clip);
      expect(Math.min(...steps(shown)), clip).toBeGreaterThanOrEqual(0);
      expect(Math.min(...lateness(pictures, clip)), clip).toBeGreaterThanOrEqual(0);
      // It moves on all the way, not only at the end.
      expect(new Set(shown).size, clip).toBeGreaterThan(5);
    }
    const there = Object.fromEntries(Object.entries(places).map(([clip, at]) => [clip, at + 77]));
    expect(await exact(there)).toEqual(there);
    expect(codec.decoders.size).toBe(3);
    await close();
  });

  it('are fewer after the share got smaller, and more once it has room again', async () => {
    const { room, media, settle, play, close } = await openStudio();
    let at: Clocks = { a: 110, b: 310, c: 510 };
    await settle(at);
    const playOn = async (): Promise<void> => {
      at = (await play(at, 30, 4)).at(-1)!.clocks;
    };
    room.decoders = 1;
    await playOn();
    expect(media.openDecoders).toBe(1);
    room.decoders = 3;
    await playOn();
    expect(media.openDecoders).toBe(3);
    await settle(at);
    await close();
  });

  it('are one while an export holds the video, each frame its own', async () => {
    const { codec, media, exact, close } = await openStudio();
    const release = await media.load([{ sha256: HASH, type: 'mp4', name: 'clip.mp4' }]);
    for (const at of [300, 301, 302, 340]) {
      expect(await exact({ a: at, b: at + 40 })).toEqual({ a: at, b: at + 40 });
    }
    expect(codec.made).toBe(1);
    release();
    await close();
  });
});

describe('the frames kept for the clips of one video', () => {
  it('are not pushed out by the other clips before they are shown', async () => {
    // Twelve frames: what a quarter of the default limit holds of a 4K video.
    const { codec, media, settle, play, close } = await openStudio({ decoders: 3, frames: 12 });
    const start = { a: 110, b: 310 };
    await settle(start);
    const before = codec.decoded.length;
    const pictures = await play(start, 100, 3);
    onTime(pictures, ['a', 'b']);
    expect(codec.decoded.length - before).toBeLessThan(2 * 100 + 60);
    expect(media.frameBytes).toBeLessThanOrEqual(12 * WIDTH * HEIGHT * 4);
    await close();
  });

  it('are every few of a clip when they do not fit, without decoding any twice', async () => {
    const { codec, settle, play, exact, close } = await openStudio({ decoders: 3, frames: 12 });
    const start = { a: 110, b: 310, c: 510 };
    await settle(start);
    const before = codec.decoded.length;
    const pictures = await play(start, 100, 3);
    for (const clip of ['a', 'b', 'c']) {
      const late = lateness(pictures, clip);
      expect(Math.min(...late), clip).toBeGreaterThanOrEqual(0);
      expect(Math.max(...late.slice(START)), clip).toBeLessThan(10);
      expect(Math.min(...steps(shownBy(pictures, clip))), clip).toBeGreaterThanOrEqual(0);
    }
    expect(codec.decoded.length - before).toBeLessThan(3 * 100 + 60);
    expect(await exact({ a: 211, b: 411, c: 611 })).toEqual({ a: 211, b: 411, c: 611 });
    await close();
  });
});
