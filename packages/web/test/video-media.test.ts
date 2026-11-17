/**
 * Videos the user adds, as the renderer decodes them: the frames fed to the decoder from the key
 * frame before the one asked for, B-frames put in order, every frame closed or kept, the frame of
 * a time the same whatever was asked before (seeking back included), and the export waiting for
 * exactly the frames it draws. A fake decoder stands for WebCodecs: it holds frames back as a
 * decoder of B-frames does, and refuses a delta frame that does not follow its key frame.
 */
import { NO_KEYS } from '@ord/core';
import { Sprite, Texture } from 'pixi.js';
import type { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { CLASSIC_THEME, defaultLayout, defaultSkinIni } from '@ord/core';
import type { PlacedElement } from '@ord/core';
import type { Placement } from '@ord/core/edit';
import { makeMp4 } from '../../../test-support/videos.ts';
import type { Mp4Sample } from '../../../test-support/videos.ts';
import { ElementLayers } from '../src/render/hud/element-layers.ts';
import { Hud } from '../src/render/hud/hud.ts';
import { computeLayout } from '../src/render/layout.ts';
import { AssetMedia, MissingPicture } from '../src/render/media/asset-media.ts';
import type { PictureDecoder } from '../src/render/media/asset-media.ts';
import { TrackDecoder } from '../src/render/media/track-decoder.ts';
import type { CodecFactory, DecodedFrame, FrameSource } from '../src/render/media/track-decoder.ts';
import { videoReorder } from '../src/render/media/video-clip.ts';
import type { VideoBackend } from '../src/render/media/video-clip.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import type { HudState } from '../src/render/types.ts';
import { sleep } from '../../../test-support/timing.ts';
import { fakeCodec } from './fake-video-codec.ts';
import { openMemoryFile } from './media-memory.ts';

/**
 * Twelve frames of 40 ms in groups of four, each group coded I P B B (so that frames 1 and 2 are
 * presented before frame 3, which is decoded before them).
 */
function reorderedSamples(groups: number): Mp4Sample[] {
  const samples: Mp4Sample[] = [];
  for (let group = 0; group < groups; group++) {
    // Decode order I P B B; presented I B B P.
    samples.push({ size: 8, duration: 40, offset: 40, key: true });
    samples.push({ size: 8, duration: 40, offset: 120, key: false });
    samples.push({ size: 8, duration: 40, offset: 0, key: false });
    samples.push({ size: 8, duration: 40, offset: 0, key: false });
  }
  return samples;
}

const FILE = makeMp4({ samples: reorderedSamples(3), edit: { start: 40 }, width: 16, height: 8 });
const HASH = 'e'.repeat(64);

/** A backend of the fake decoder whose textures are labelled with their frame. */
function fakeBackend(codec = fakeCodec(), unsupported: string | null = null) {
  const backend: VideoBackend = {
    open: async (sha256) => (sha256 === HASH ? await openMemoryFile(FILE) : null),
    unsupported: async () => unsupported,
    codec: () => codec.factory,
    texture: async (frame) => {
      const texture = new Texture();
      Object.defineProperty(texture, 'label', { value: `frame ${frame.timestamp}` });
      frame.close();
      return texture;
    },
  };
  return { backend, codec };
}

const NO_PICTURES: PictureDecoder = {
  fetch: async () => null,
  still: async () => Texture.EMPTY,
  animation: async () => ({ count: 0, frame: async () => Texture.EMPTY, close: () => {} }),
};

const label = (texture: Texture | null): string =>
  texture === null ? 'none' : (new Sprite(texture).texture as Texture & { label: string }).label;

describe('TrackDecoder', () => {
  it('feeds a group of thousands of frames a part at a time, not all it holds back at once', async () => {
    // One key frame and 2999 delta frames, as a screen recording has.
    const frames = 3000;
    const ranges: [number, number][] = [];
    let handed = 0;
    const source: FrameSource = {
      frames,
      decodeIndexOf: async (presentation) => presentation,
      startsAround: async () => ({ before: 0, after: frames }),
      samples: async (from, to) => {
        ranges.push([from, to]);
        return Array.from({ length: to - from }, (_, i) => ({
          start: from + i === 0,
          presentation: from + i,
          data: new Uint8Array(1),
        }));
      },
    };
    const factory: CodecFactory = ({ output, dequeue }) => ({
      decodeQueueSize: 0,
      configure: () => {},
      decode: (chunk) => {
        // Every frame comes out at once.
        setTimeout(() => {
          output({ timestamp: chunk.timestamp, close: () => {} });
          dequeue();
        }, 0);
      },
      flush: () => sleep(5),
      reset: () => {},
      close: () => {},
    });
    const track = new TrackDecoder(source, null, factory, () => {
      handed++;
    });
    await track.decode(2500, 1);
    expect(handed).toBe(1);
    // Every sample up to the frame was fed, in parts of at most 64.
    expect(ranges[0]![0]).toBe(0);
    expect(Math.max(...ranges.map(([from, to]) => to - from))).toBeLessThanOrEqual(64);
    expect(ranges.at(-1)![1]).toBeGreaterThan(2500);
    track.close();
  });

  async function decoder(delay = 2) {
    const codec = fakeCodec(delay);
    const got = new Map<number, DecodedFrame>();
    const file = await openMemoryFile(FILE);
    const track = new TrackDecoder(
      file.frameSource(),
      videoReorder(file.header.video!),
      codec.factory,
      (index, frame) => {
        got.get(index)?.close();
        got.set(index, frame);
      },
    );
    return { codec, got, track };
  }

  it('decodes from the key frame, puts B-frames in order and keeps only the window', async () => {
    const { codec, got, track } = await decoder();
    await track.decode(1, 1);
    expect([...got.keys()]).toEqual([1]);
    // The key frame, then on as the decoder needed; frame 1 is the third sample.
    expect(codec.fed.slice(0, 3)).toEqual([0, 1, 2]);
    for (const frame of got.values()) frame.close();
    expect(codec.open).toBe(0);
  });

  it('goes on where it was for later frames of the run, and decodes each sample once', async () => {
    const { codec, got, track } = await decoder();
    for (let index = 0; index < 12; index++) {
      if (!got.has(index)) await track.decode(index, 3);
      expect(got.has(index)).toBe(true);
    }
    expect([...codec.fed].sort((a, b) => a - b)).toEqual(Array.from({ length: 12 }, (_, i) => i));
  });

  it('starts again from the key frame for an earlier frame, or one of a later group', async () => {
    const { codec, got, track } = await decoder();
    await track.decode(6, 1);
    codec.fed.length = 0;
    await track.decode(2, 1);
    expect(codec.fed[0]).toBe(0);
    expect(got.has(2)).toBe(true);
    codec.fed.length = 0;
    await track.decode(10, 1);
    expect(codec.fed[0]).toBe(8);
    expect(got.has(10)).toBe(true);
  });

  it('flushes at the end of a group when a frame is held back, whatever the delay', async () => {
    for (const delay of [0, 1, 3, 10]) {
      const { got, track } = await decoder(delay);
      await track.decode(3, 1);
      await track.decode(11, 1);
      expect([...got.keys()].sort()).toEqual([11, 3].sort());
    }
  });

  it('starts runs of H.264 only at IDR pictures, not at the I-frames of an open group', async () => {
    // Groups of four; the second and third start with I-frames that are not IDR pictures.
    const open = reorderedSamples(3).map((sample, index) =>
      index >= 4 && sample.key ? { ...sample, idr: false } : sample,
    );
    const file = makeMp4({ samples: open, edit: { start: 40 }, width: 16, height: 8 });
    const opened = await openMemoryFile(file);
    const codec = fakeCodec();
    const got = new Map<number, DecodedFrame>();
    const decoder = new TrackDecoder(
      opened.frameSource(),
      videoReorder(opened.header.video!),
      codec.factory,
      (index, frame) => {
        got.get(index)?.close();
        got.set(index, frame);
      },
    );
    await decoder.decode(10, 1);
    // From the IDR picture at the start, through the open groups' I-frames as delta frames.
    expect(codec.fed[0]).toBe(0);
    expect(codec.fed).toContain(8);
    expect(got.has(10)).toBe(true);
  });

  it('rejects when the decoder fails', async () => {
    const { codec, track } = await decoder();
    codec.failOn(2);
    await expect(track.decode(3, 1)).rejects.toThrow(/damaged/);
  });
});

describe('videos in the asset media', () => {
  it('show the frame of the element time, looping or holding the last frame', async () => {
    const media = new AssetMedia(NO_PICTURES, 1024 * 1024, fakeBackend().backend);
    const video = media.useVideo(HASH, true);
    await video.loaded;
    expect(video.status).toBe('ready');
    // Until the page of the index that tells is fetched, the frame is not known.
    expect(video.frameAt(0, true)).toBe(-1);
    await video.warm([0], true);
    // 12 frames of 40 ms: 480 ms long.
    expect(video.frameAt(0, true)).toBe(0);
    expect(video.frameAt(85, true)).toBe(2);
    expect(video.frameAt(480 + 85, true)).toBe(2);
    expect(video.frameAt(480 + 85, false)).toBe(11);
    expect(video.frameAt(-50, false)).toBe(0);
    media.releaseVideo(video, true);
  });

  it('give an export exactly its frames, the same whatever was drawn before', async () => {
    const { backend, codec } = fakeBackend();
    const media = new AssetMedia(NO_PICTURES, 1024 * 1024, backend);
    const release = await media.load([{ sha256: HASH, type: 'mp4', name: 'clip.mp4' }]);
    const looping = media.useVideo(HASH, true);
    const holding = media.useVideo(HASH, false);
    // Frames in an order an export with motion blur, then a seek back, asks for them.
    const times = [0, 45, 90, 400, 130, 10, 600, 300, 1000, 0];
    const shown: string[] = [];
    for (const time of times) {
      await media.prepare([time]);
      shown.push(
        `${label(looping.textureAt(time, true))}|${label(holding.textureAt(time, false))}`,
      );
    }
    expect(shown).toEqual(
      times.map((time) => {
        const loop = Math.floor((time % 480) / 40);
        const hold = Math.min(11, Math.floor(time / 40));
        return `frame ${loop}|frame ${hold}`;
      }),
    );
    media.releaseVideo(looping, true);
    media.releaseVideo(holding, false);
    release();
    // Every decoded frame was made a texture or closed.
    expect(codec.open).toBe(0);
    expect(media.frameBytes).toBe(0);
  });

  it('decodes no more than an export asks for: showing a prepared frame prefetches nothing', async () => {
    const { backend, codec } = fakeBackend();
    const media = new AssetMedia(NO_PICTURES, 1024 * 1024, backend);
    const release = await media.load([{ sha256: HASH, type: 'mp4', name: 'clip.mp4' }]);
    const video = media.useVideo(HASH, false);
    for (const time of [0, 130, 300]) {
      await media.prepare([time]);
      const asked = [...codec.fed];
      expect(label(video.textureAt(time, false))).toBe(`frame ${Math.floor(time / 40)}`);
      // A prefetch would be started in the background: give it time to feed the decoder.
      await sleep(60);
      expect(codec.fed).toEqual(asked);
    }
    media.releaseVideo(video, false);
    release();
  });

  it('let go of the frames an export pinned once the export is done', async () => {
    const frame = 16 * 8 * 4;
    const media = new AssetMedia(NO_PICTURES, frame * 2, fakeBackend().backend);
    const release = await media.load([{ sha256: HASH, type: 'mp4', name: 'clip.mp4' }]);
    const video = media.useVideo(HASH, false);
    await media.prepare([0, 40, 80, 120]);
    expect(media.frameBytes).toBeGreaterThanOrEqual(frame * 4);
    release();
    // The player goes on: the budget holds again.
    for (const time of [200, 240, 280, 320]) {
      await expect.poll(() => label(video.textureAt(time, false))).toBe(`frame ${time / 40}`);
    }
    expect(media.frameBytes).toBeLessThanOrEqual(frame * 2);
    media.releaseVideo(video, false);
  });

  it('show the last frame in the player until the one asked for is decoded', async () => {
    const media = new AssetMedia(NO_PICTURES, 1024 * 1024, fakeBackend().backend);
    let changes = 0;
    media.subscribe(() => changes++);
    const video = media.useVideo(HASH, false);
    await video.loaded;
    expect(video.textureAt(0, false)).toBeNull();
    await expect.poll(() => label(video.textureAt(0, false))).toBe('frame 0');
    // Until frame 6 is decoded, the latest frame decoded before it is shown (a few are, by then).
    const waiting = Number(label(video.textureAt(250, false)).slice('frame '.length));
    expect(waiting).toBeLessThan(6);
    await expect.poll(() => label(video.textureAt(250, false))).toBe('frame 6');
    expect(changes).toBeGreaterThan(1);
    expect(label(await video.firstFrame())).toBe('frame 0');
    media.releaseVideo(video, false);
  });

  it('show the nearest decoded frame before the one asked for, so a decode behind the clock goes on', async () => {
    const frameBytes = 16 * 8 * 4;
    const media = new AssetMedia(NO_PICTURES, 1024 * 1024, fakeBackend().backend);
    const video = media.useVideo(HASH, false);
    await video.loaded;
    await expect.poll(() => label(video.textureAt(0, false))).toBe('frame 0');
    await expect.poll(() => media.frameBytes).toBeGreaterThanOrEqual(2 * frameBytes);
    // The clock is far past what is decoded (frame 11): the picture is the latest frame decoded,
    // not the one it stood on.
    const shown = label(video.textureAt(450, false));
    expect(shown).not.toBe('frame 0');
    expect(shown).not.toBe('frame 11');
    expect(Number(shown.slice('frame '.length))).toBeLessThan(11);
    await expect.poll(() => label(video.textureAt(450, false))).toBe('frame 11');
    media.releaseVideo(video, false);
  });

  it('decode the frames after the decoded ones before the clock reaches them, playing forward', async () => {
    const frameBytes = 16 * 8 * 4;
    const media = new AssetMedia(NO_PICTURES, 1024 * 1024, fakeBackend().backend);
    const video = media.useVideo(HASH, false);
    await video.loaded;
    // Frame 3 is shown; only the frames the decode that gave it came out with are decoded after
    // it, and showing it asks for more, by itself, until half a window of them is ahead of it
    // (frames 3 to 7).
    await expect.poll(() => label(video.textureAt(3 * 40 + 5, false))).toBe('frame 3');
    await expect
      .poll(() => {
        video.textureAt(3 * 40 + 5, false);
        return media.frameBytes;
      })
      .toBeGreaterThanOrEqual(5 * frameBytes);
    media.releaseVideo(video, false);
  });

  it('stay on the frame shown through a seek back, never showing frames kept from an earlier visit', async () => {
    const media = new AssetMedia(NO_PICTURES, 1024 * 1024, fakeBackend().backend);
    const video = media.useVideo(HASH, false);
    await video.loaded;
    // Frames 0 to 7 are decoded and kept from an earlier visit.
    await media.prepare([0]);
    // The player is at frame 10 (the third group: its key frame is 8).
    await expect.poll(() => label(video.textureAt(10 * 40 + 5, false))).toBe('frame 10');
    // It seeks back to frame 8, which is not kept: until it is decoded the picture stays on
    // frame 10, and the kept frames before 8 are not for the new time.
    const seen: string[] = [label(video.textureAt(8 * 40 + 5, false))];
    await expect
      .poll(() => {
        const shown = label(video.textureAt(8 * 40 + 5, false));
        seen.push(shown);
        return shown;
      })
      .toBe('frame 8');
    expect(seen[0]).toBe('frame 10');
    expect(seen.every((shown) => shown === 'frame 10' || shown === 'frame 8')).toBe(true);
    media.releaseVideo(video, false);
  });

  it('decodes the frame the player asks for itself, not in steps, when exact decodes keep moving the decoder', async () => {
    const media = new AssetMedia(NO_PICTURES, 1024 * 1024, fakeBackend().backend);
    const video = media.useVideo(HASH, false);
    await video.loaded;
    // The player asks for frame 9, and an exact draw (another renderer's, say) takes the decoder
    // back to frame 0 before the answer is drawn, again and again: the frame must still come.
    await media.prepare([0]);
    for (let round = 0; round < 3; round++) {
      video.textureAt(9 * 40 + 5, false);
      await sleep(50);
      await media.prepare([0]);
    }
    expect(label(video.textureAt(9 * 40 + 5, false))).toBe('frame 9');
    media.releaseVideo(video, false);
  });

  it('fail an export naming the file when the video is gone, not decodable or damaged', async () => {
    const gone = new AssetMedia(NO_PICTURES, 1024, fakeBackend().backend);
    await expect(
      gone.load([{ sha256: 'f'.repeat(64), type: 'webm', name: 'gone.webm' }]),
    ).rejects.toThrow(/The video "gone\.webm" is not in the library any more/);
    const refused = new AssetMedia(
      NO_PICTURES,
      1024,
      fakeBackend(fakeCodec(), 'This computer cannot decode the video codec.').backend,
    );
    await expect(refused.load([{ sha256: HASH, type: 'mp4', name: 'clip.mp4' }])).rejects.toThrow(
      /"clip\.mp4" cannot be shown: This computer cannot decode/,
    );
    const codec = fakeCodec();
    codec.failOn(5);
    const broken = new AssetMedia(NO_PICTURES, 1024 * 1024, fakeBackend(codec).backend);
    await broken.load([{ sha256: HASH, type: 'mp4', name: 'clip.mp4' }]);
    const video = broken.useVideo(HASH, false);
    await broken.prepare([0]);
    const failure = await broken.prepare([200]).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(MissingPicture);
    expect((failure as Error).message).toMatch(/The video "clip\.mp4" cannot be shown: .*damaged/);
    expect(video.status).toBe('failed');
  });
});

describe('the video element', () => {
  const NO_TEXTURES = {
    image: () => null,
    animation: () => [],
    frameDuration: () => 1000,
    font: () => new Map(),
  } as unknown as SkinTextures;
  const STATE: HudState = {
    score: 0,
    combo: 0,
    maxCombo: 0,
    accuracy: 1,
    client: 'lazer',
    health: 1,
    showSkip: false,
    countdown: null,
    songProgress: null,
    keys: { ...NO_KEYS, labels: ['K1', 'K2'], down: [false, false], counts: [0, 0] },
    hitError: { unstableRate: null, marks: [], average: 0 },
    judgements: { count300: 0, count100: 0, count50: 0, countMiss: 0 },
  };

  it('draws the frame of the video time into its box', async () => {
    const media = new AssetMedia(NO_PICTURES, 1024 * 1024, fakeBackend().backend);
    const layout = defaultLayout();
    const element: PlacedElement = {
      id: 'custom-1',
      type: 'video',
      styleId: 'builtin:video.plain',
      options: { file: HASH, fit: 'stretch', loop: false, audio: 'muted', volume: 100 },
      rect: { x: 100, y: 200, width: 320, height: 160 },
      anchor: 'auto',
      rotation: 0,
      opacity: 1,
      locked: false,
      name: null,
      visible: true,
      scenes: ['gameplay'],
    };
    layout.elements.push(element);
    const hud = new Hud(
      NO_TEXTURES,
      defaultSkinIni(),
      {
        hit300: 31.5,
        hit100: 75.5,
        hit50: 119.5,
        missAfter: 121,
      },
      { layout, theme: CLASSIC_THEME, media },
    );
    expect(hud.warnings).toEqual([]);
    // As an export does: the job's files are loaded before anything is drawn.
    const release = await media.load([{ sha256: HASH, type: 'mp4', name: 'clip.mp4' }]);
    hud.layout({ frame: computeLayout(1920, 1080), resolution: 1 });
    const holder = hud.container.children.at(-1)!;
    const found: Sprite[] = [];
    const walk = (node: Container): void => {
      if (node instanceof Sprite) found.push(node);
      for (const child of node.children) walk(child);
    };
    walk(holder);
    const sprite = found[0]!;
    for (const [time, frame] of [
      [0, 'frame 0'],
      [130, 'frame 3'],
      [5000, 'frame 11'],
      [45, 'frame 1'],
    ] as const) {
      await media.prepare([time]);
      hud.update({ ...STATE, videoTime: time }, 0);
      expect(sprite.visible).toBe(true);
      expect(label(sprite.texture)).toBe(frame);
    }
    hud.destroy();
    release();
    expect(media.frameBytes).toBe(0);
  });

  it('plays the file from where its clip starts, not from the start of the video', async () => {
    const media = new AssetMedia(NO_PICTURES, 1024 * 1024, fakeBackend().backend);
    const layout = defaultLayout();
    layout.elements.push({
      id: 'custom-1',
      type: 'video',
      styleId: 'builtin:video.plain',
      options: { file: HASH, fit: 'stretch', loop: false, audio: 'muted', volume: 100 },
      rect: { x: 0, y: 0, width: 320, height: 160 },
      anchor: 'auto',
      rotation: 0,
      opacity: 1,
      locked: false,
      name: null,
      visible: true,
      scenes: ['gameplay'],
    });
    // The time line shows the element with a clip that reads its file at 130 ms (the frame 3),
    // while the video itself is at 5000 ms.
    let fileClock: number | null = 130;
    const placement: Placement = {
      rect: null,
      position: [0, 0],
      scale: 1,
      rotation: 0,
      opacity: 1,
      crop: [0, 0, 0, 0],
    };
    const hud = new Hud(
      NO_TEXTURES,
      defaultSkinIni(),
      { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 },
      {
        layout,
        theme: CLASSIC_THEME,
        media,
        shown: () => new Map([['custom-1', { placement, opacity: 1, clock: fileClock }]]),
      },
    );
    const release = await media.load([{ sha256: HASH, type: 'mp4', name: 'clip.mp4' }]);
    hud.layout({ frame: computeLayout(1920, 1080), resolution: 1 });
    const found: Sprite[] = [];
    const walk = (node: Container): void => {
      if (node instanceof Sprite) found.push(node);
      for (const child of node.children) walk(child);
    };
    walk(hud.container.children.at(-1)!);
    await media.prepare([130, 5000]);
    hud.update({ ...STATE, videoTime: 5000 }, 0);
    expect(label(found[0]!.texture)).toBe('frame 3');
    // An element whose clip has no file clock follows the video's time.
    fileClock = null;
    hud.update({ ...STATE, videoTime: 5000 }, 16);
    expect(label(found[0]!.texture)).toBe('frame 11');
    hud.destroy();
    release();
  });

  it("dims the video's own pixels, never its opacity", async () => {
    const media = new AssetMedia(NO_PICTURES, 1024 * 1024, fakeBackend().backend);
    const layout = defaultLayout();
    layout.elements.push({
      id: 'custom-1',
      type: 'video',
      styleId: 'builtin:video.plain',
      options: { file: HASH, fit: 'stretch', loop: false, audio: 'muted', volume: 100, dim: 70 },
      rect: { x: 0, y: 0, width: 1920, height: 1080 },
      anchor: 'auto',
      rotation: 0,
      opacity: 1,
      locked: false,
      name: null,
      visible: true,
      scenes: ['gameplay'],
    });
    const hud = new Hud(
      NO_TEXTURES,
      defaultSkinIni(),
      { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 },
      { layout, theme: CLASSIC_THEME, media },
    );
    const release = await media.load([{ sha256: HASH, type: 'mp4', name: 'clip.mp4' }]);
    hud.layout({ frame: computeLayout(1920, 1080), resolution: 1 });
    const holder = hud.container.children.at(-1)!;
    const found: Sprite[] = [];
    const walk = (node: Container): void => {
      if (node instanceof Sprite) found.push(node);
      for (const child of node.children) walk(child);
    };
    walk(holder);
    await media.prepare([0]);
    hud.update({ ...STATE, videoTime: 0 }, 0);
    const sprite = found[0]!;
    expect(sprite.visible).toBe(true);
    // 30 % of the light is left (255 × 0.3 ≈ 77), and the picture is as opaque as before: what
    // is under the video must not show through it.
    expect(sprite.tint).toBe(0x4d4d4d);
    expect(sprite.alpha).toBe(1);
    expect(holder.alpha).toBe(1);
    hud.destroy();
    release();
  });

  it('asks the media for no frame while a frame is only gone through, not drawn', async () => {
    const { backend, codec } = fakeBackend();
    const media = new AssetMedia(NO_PICTURES, 1024 * 1024, backend);
    const element: PlacedElement = {
      id: 'custom-1',
      type: 'video',
      styleId: 'builtin:video.plain',
      options: { file: HASH, fit: 'stretch', loop: false, audio: 'muted', volume: 100 },
      rect: { x: 100, y: 200, width: 320, height: 160 },
      anchor: 'auto',
      rotation: 0,
      opacity: 1,
      locked: false,
      name: null,
      visible: true,
      scenes: ['gameplay'],
    };
    const layout = defaultLayout();
    layout.elements.push(element);
    const layers = new ElementLayers(
      NO_TEXTURES,
      defaultSkinIni(),
      { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 },
      { layout, theme: CLASSIC_THEME, media },
      new Set([element.id]),
    );
    layers.layout({ frame: computeLayout(1920, 1080), resolution: 1 });
    const video = media.useVideo(HASH, false);
    await video.loaded;
    await video.warm([0], false);
    // A dry frame (a warm-up's) shows nothing, so it decodes nothing.
    for (let time = 0; time < 400; time += 40) {
      layers.show(element.id, element.rect, STATE, 0, time, true);
    }
    await sleep(50);
    expect(codec.fed).toEqual([]);
    // A drawn frame asks for its frame.
    layers.show(element.id, element.rect, STATE, 0, 130, false);
    await expect.poll(() => codec.fed.length).toBeGreaterThan(0);
    media.releaseVideo(video, false);
    layers.destroy();
  });
});
