import { Graphics } from 'pixi.js';
import { afterEach, expect, it, vi } from 'vitest';
import { Backdrop } from '../src/render/backdrop.ts';
import type { BackgroundShown } from '../src/render/backdrop.ts';
import { TrackStack } from '../src/render/track-stack.ts';

const FRAME = { width: 1920, height: 1080 };

const shown = (colour: string, left: number): BackgroundShown => ({
  track: 0,
  placement: {
    rect: null,
    position: [0, 0],
    scale: 1,
    rotation: 0,
    opacity: 1,
    crop: [left, 0, 0, 0],
  },
  opacity: 1,
  dim: 0,
  blur: 0,
  colour,
});

afterEach(() => vi.restoreAllMocks());

it('draws a colour and a crop again only when they change', () => {
  const rect = vi.spyOn(Graphics.prototype, 'rect');
  const backdrop = new Backdrop(new TrackStack(FRAME), null);
  const drawnFor = (...look: Parameters<typeof shown>): number => {
    rect.mockClear();
    backdrop.show([shown(...look)], [], FRAME, 1);
    return rect.mock.calls.length;
  };
  expect(drawnFor('#102030', 0.1)).toBe(2);
  expect(drawnFor('#102030', 0.1)).toBe(0);
  expect(drawnFor('#102030', 0.2)).toBe(1);
  expect(drawnFor('#405060', 0.2)).toBe(1);
  backdrop.destroy();
});

it('turns a background about the middle of the frame, and crops it by the frame, in every shape', () => {
  const backgroundIn = (frame: typeof FRAME) => {
    const stack = new TrackStack(frame);
    const backdrop = new Backdrop(stack, null);
    const look = shown('#102030', 0.25);
    const rect = vi.spyOn(Graphics.prototype, 'rect');
    backdrop.show([{ ...look, placement: { ...look.placement, rotation: 180 } }], [], frame, 1);
    const [, crop] = rect.mock.calls;
    const [display] = stack.over.children;
    display!.updateLocalTransform();
    const { x, y } = display!.localTransform.apply({ x: 0, y: 0 });
    backdrop.destroy();
    rect.mockRestore();
    return { corner: [Math.round(x), Math.round(y)], crop };
  };
  expect(backgroundIn(FRAME)).toEqual({ corner: [1920, 1080], crop: [480, 0, 1440, 1080] });
  expect(backgroundIn({ width: 1080, height: 1920 })).toEqual({
    corner: [1080, 1920],
    crop: [270, 0, 810, 1920],
  });
});
