/** Stands in for the files of the built-in styles, which the window reads and decodes. */
import { vi } from 'vitest';
import { elementClipsOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { withElement } from './project-fixtures.ts';

/** The only opaque pixels of a picture here. */
const PAINTED = { x: 100, y: 120, width: 40, height: 30 };
const SIZE = { width: 400, height: 300 };

export class FakeBitmap {
  closed = false;
  readonly from: readonly number[];
  readonly width: number;
  readonly height: number;
  constructor(from: readonly number[]) {
    this.from = from;
    this.width = from[2]!;
    this.height = from[3]!;
  }
  close(): void {
    this.closed = true;
  }
}

const canvasOf = (empty: boolean) =>
  class {
    getContext(): unknown {
      return {
        drawImage: () => {},
        getImageData: (_x: number, _y: number, width: number, height: number) => {
          const data = new Uint8ClampedArray(width * height * 4);
          if (empty) return { data };
          for (let y = PAINTED.y; y < PAINTED.y + PAINTED.height; y++) {
            for (let x = PAINTED.x; x < PAINTED.x + PAINTED.width; x++) {
              data[(y * width + x) * 4 + 3] = 255;
            }
          }
          return { data };
        },
      };
    }
  };

/** Every file asked for is answered with `status`, once `arrived`; undone by `unstubAllGlobals`. */
export function servePictures({ status = 200, arrived = Promise.resolve(), empty = false } = {}) {
  const bitmaps: FakeBitmap[] = [];
  const asked: string[] = [];
  vi.stubGlobal('OffscreenCanvas', canvasOf(empty));
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url);
    await arrived;
    return { ok: status === 200, status, blob: () => Promise.resolve(new Blob()) };
  });
  vi.stubGlobal('createImageBitmap', (_from: unknown, ...part: number[]) => {
    const made = new FakeBitmap(part.length > 0 ? part : [0, 0, SIZE.width, SIZE.height]);
    bitmaps.push(made);
    return Promise.resolve(made);
  });
  return { bitmaps, asked, open: () => bitmaps.filter(({ closed }) => !closed).length };
}

/** `timeline` with a character drawn by Horns from `at` on. */
export function withHorns(timeline: EditTimeline, at: number): EditTimeline {
  const added = withElement(timeline, 'character', null, at);
  const clip = elementClipsOf(added.timeline).find(({ id }) => id === added.id)!;
  clip.styleId = 'builtin:character.horns';
  return added.timeline;
}

export const HORNS_PICTURES = 29;
/** Longer than the pictures of a style stay when nothing keeps them, ms. */
export const LONG = 60_000;
