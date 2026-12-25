/**
 * The player's HUD with clips of one video file on screen at once: each shows the frames of its own
 * clock, and what one does leaves the other alone.
 */
import { NO_KEYS, defaultSkinIni } from '@ord/core';
import { Sprite } from 'pixi.js';
import type { Container, Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { nextTurn } from '../../../test-support/timing.ts';
import { Hud } from '../src/render/hud/hud.ts';
import { computeLayout } from '../src/render/layout.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import type { HudState } from '../src/render/types.ts';
import { HASH, openStudio, tickByTurns } from './clips-studio.ts';
import type { Clocks } from './clips-studio.ts';
import { added, videoLook } from './hud-look.ts';

tickByTurns();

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

/** The player's HUD over two clips of the video, one on each of two tracks. */
async function openPlayer() {
  const studio = await openStudio();
  const clips = ['a', 'b'].map((id, track) => {
    const clip = added(id, 'video', 'builtin:video.plain', {
      file: HASH,
      fit: 'fill',
      loop: false,
    });
    const { look } = clip.look;
    return { ...clip, look: { ...clip.look, key: `${look}@${track}`, track } };
  });
  let clocks: Clocks = {};
  const base = videoLook(clips, { media: studio.media });
  const hud = new Hud(
    NO_TEXTURES,
    defaultSkinIni(),
    { hit300: 30, hit100: 70, hit50: 110, missAfter: 120 },
    {
      ...base,
      shown: () =>
        new Map(
          [...base.shown!(0)!]
            .filter(([id]) => clocks[id] !== undefined)
            .map(([id, clip]) => [id, { ...clip, clock: clocks[id]! * 20 + 5 }]),
        ),
    },
  );
  hud.layout({ frame: computeLayout(1920, 1080), resolution: 1 });
  const sprites = hud.stack.over.children.map((holder) => {
    const found: Sprite[] = [];
    const walk = (node: Container): void => {
      if (node instanceof Sprite) found.push(node);
      for (const child of node.children) walk(child);
    };
    walk(holder);
    return found[0]!;
  });
  /** Draws a picture of the clips at `next` (frames of the file); the frame each shows. */
  const draw = (next: Clocks): Record<string, number | null> => {
    clocks = next;
    hud.update({ ...STATE, videoTime: 0 }, 0);
    return Object.fromEntries(
      ['a', 'b'].map((id, track) => {
        const sprite = sprites[track]!;
        const texture = sprite.texture as Texture & { label?: string };
        return [id, sprite.visible ? Number(texture.label) : null];
      }),
    );
  };
  /** Draws `still` until each clip shows its own frame; what was shown before. */
  const settle = async (still: Clocks) => {
    const seen: Record<string, number | null>[] = [];
    for (let turn = 0; turn < 3000; turn++) {
      const shown = draw(still);
      if (Object.entries(still).every(([id, frame]) => shown[id] === frame)) return seen;
      seen.push(shown);
      await studio.work(1);
    }
    throw new Error(`Not there after 3000 turns; shown: ${JSON.stringify(seen.at(-1))}`);
  };
  const close = async (): Promise<void> => {
    hud.destroy();
    await nextTurn();
    await studio.close();
  };
  return { ...studio, draw, settle, close };
}

/** Whether frame `shown` of a clip is one of the part of the file around `clock`. */
const near = (shown: number | null | undefined, clock: number): boolean =>
  shown === null || shown === undefined || (shown <= clock && clock - shown < 100);

describe('two clips of one video in the player', () => {
  it('each play their own part of the file, with a decoder each', async () => {
    const { draw, settle, work, media, close } = await openPlayer();
    await settle({ a: 100, b: 600 });
    for (let n = 1; n <= 60; n++) {
      const [a, b] = [100 + n, 600 + n];
      const shown = draw({ a, b });
      expect([near(shown.a, a), near(shown.b, b)], JSON.stringify({ a, b, shown })).toEqual([
        true,
        true,
      ]);
      await work(3);
    }
    expect(media.openDecoders).toBe(2);
    await close();
  });

  it('leave each other alone when one is moved', async () => {
    const { settle, media, close } = await openPlayer();
    await settle({ a: 100, b: 600 });
    const seen = await settle({ a: 100, b: 800 });
    for (const shown of seen) {
      expect(shown.a, JSON.stringify(shown)).toBe(100);
      expect(shown.b, JSON.stringify(shown)).toBe(600);
    }
    expect(media.openDecoders).toBe(2);
    await close();
  });

  it('play on alone after the other has gone', async () => {
    const { draw, settle, work, close } = await openPlayer();
    await settle({ a: 100, b: 600 });
    for (let n = 1; n <= 60; n++) {
      const shown = draw({ a: 100 + n });
      expect(near(shown.a, 100 + n), JSON.stringify({ n, shown })).toBe(true);
      await work(3);
    }
    await close();
  });

  it('share one decoder at the same time of the file, and give back the other when one goes', async () => {
    const { settle, work, media, close } = await openPlayer();
    await settle({ a: 100, b: 100 });
    expect(media.openDecoders).toBe(1);
    await settle({ a: 100, b: 600 });
    expect(media.openDecoders).toBe(2);
    await settle({ a: 100 });
    await work(10);
    expect(media.openDecoders).toBe(1);
    await close();
  });
});
