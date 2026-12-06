/**
 * The tests' read of a canvas's pixels (`hashCanvas`, `litShare`) reads the canvas's own drawing
 * buffer, whichever framebuffer the renderer left bound for reading, and leaves that binding as
 * it found it. The context is a fake that records the calls.
 */
import { describe, expect, it } from 'vitest';
import { hashCanvas, litShare } from '../src/export/test-hook.ts';

const READ_FRAMEBUFFER = 0x8ca8;
const OFFSCREEN = { name: 'an off-screen target' };

/** A canvas whose context holds `reading` (the read framebuffer) and records what is read from where. */
function fakeCanvas(width: number, height: number) {
  const state = { reading: OFFSCREEN as unknown, readFrom: [] as unknown[] };
  const gl = {
    READ_FRAMEBUFFER,
    READ_FRAMEBUFFER_BINDING: 0x8caa,
    RGBA: 0x1908,
    UNSIGNED_BYTE: 0x1401,
    drawingBufferWidth: width,
    drawingBufferHeight: height,
    getParameter: () => state.reading,
    bindFramebuffer: (_target: number, framebuffer: unknown) => {
      state.reading = framebuffer;
    },
    readPixels: (
      _x: number,
      _y: number,
      w: number,
      h: number,
      _f: number,
      _t: number,
      into: Uint8Array,
    ) => {
      state.readFrom.push(state.reading);
      // The canvas's own pixels are white, an off-screen target's are black.
      into.fill(state.reading === null ? 255 : 0, 0, w * h * 4);
    },
  };
  return { canvas: { getContext: () => gl } as unknown as HTMLCanvasElement, state };
}

describe('reading the pixels of a canvas for the tests', () => {
  it('reads the canvas itself, not the framebuffer the renderer left bound, and puts the binding back', () => {
    const { canvas, state } = fakeCanvas(8, 4);
    const own = hashCanvas(canvas);
    expect(state.readFrom).toEqual([null]);
    expect(state.reading).toBe(OFFSCREEN);
    // The same picture whatever was bound: the canvas's white, not the target's black.
    const other = fakeCanvas(8, 4);
    other.state.reading = null;
    expect(hashCanvas(other.canvas)).toBe(own);
  });

  it('samples the lit share of the canvas, not of the bound target', () => {
    const { canvas, state } = fakeCanvas(70, 90);
    expect(litShare(canvas)).toBe(1);
    expect(state.readFrom.every((from) => from === null)).toBe(true);
    expect(state.reading).toBe(OFFSCREEN);
  });
});
