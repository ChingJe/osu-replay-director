/**
 * The page background: how an image is fitted into the downscaled canvas, and the crossfading
 * between images, against a stand-in surface and image loader.
 */
import { describe, expect, it } from 'vitest';
import {
  FADE_IN_MS,
  FADE_OUT_MS,
  paintPlan,
  positionHost,
  startBackdrop,
} from '../src/ui/backdrop.ts';
import type {
  BackdropImage,
  BackdropLayer,
  BackdropSurface,
  ImageLoader,
  PaintPlan,
} from '../src/ui/backdrop.ts';
import { nextTurn } from '../../../test-support/timing.ts';

const VIEW = { width: 1920, height: 1080 };

describe('paintPlan', () => {
  it('keeps the full size when the image is sharp or barely blurred', () => {
    const sharp = paintPlan(VIEW, { width: 1920, height: 1080 }, 0);
    expect(sharp).toMatchObject({ width: 1920, height: 1080, blur: 0, x: 0, y: 0 });
    expect(sharp.drawWidth).toBe(1920);
    expect(paintPlan(VIEW, { width: 800, height: 600 }, 4)).toMatchObject({
      width: 1920,
      blur: 4,
    });
  });

  it('shrinks the canvas with the blur, so the radius drawn stays small', () => {
    for (const blur of [8, 20, 36, 60]) {
      const plan = paintPlan(VIEW, { width: 1600, height: 900 }, blur);
      expect(plan.width).toBe(Math.round((1920 * 4) / blur));
      // Scaled back up to the view, the radius matches the setting.
      expect((plan.blur * VIEW.width) / plan.width).toBeCloseTo(blur, 6);
      expect(plan.blur).toBeCloseTo(4, 1);
    }
  });

  it("keeps the view's proportions", () => {
    const plan = paintPlan({ width: 1280, height: 720 }, { width: 100, height: 100 }, 36);
    expect(plan.height / plan.width).toBeCloseTo(720 / 1280, 1);
  });

  it('never goes below the minimum width or above the maximum', () => {
    expect(paintPlan({ width: 400, height: 300 }, { width: 10, height: 10 }, 60).width).toBe(96);
    expect(paintPlan({ width: 5120, height: 2880 }, { width: 10, height: 10 }, 0).width).toBe(2560);
  });

  it('covers the canvas, centred, with room for the blur at the edges', () => {
    for (const image of [
      { width: 1920, height: 1080 },
      { width: 800, height: 1200 },
      { width: 3000, height: 500 },
    ]) {
      const plan = paintPlan(VIEW, image, 36);
      const bleed = plan.blur * 3;
      expect(plan.x).toBeLessThanOrEqual(-bleed + 1e-9);
      expect(plan.y).toBeLessThanOrEqual(-bleed + 1e-9);
      expect(plan.x + plan.drawWidth).toBeGreaterThanOrEqual(plan.width + bleed - 1e-9);
      expect(plan.y + plan.drawHeight).toBeGreaterThanOrEqual(plan.height + bleed - 1e-9);
      expect(plan.x + plan.drawWidth / 2).toBeCloseTo(plan.width / 2, 9);
      expect(plan.drawWidth / plan.drawHeight).toBeCloseTo(image.width / image.height, 9);
    }
  });
});

type Event =
  | { layer: number; paint: string; plan: PaintPlan }
  | { layer: number; fade: 0 | 1; duration: number; onTop: boolean };

/** A surface that records what the backdrop does, and loads that resolve when told to. */
function setup(settings = { blur: 36, dim: 45 }) {
  const events: Event[] = [];
  const dims: number[] = [];
  let resize: (() => void) | null = null;
  let removed = false;
  const layer = (index: number): BackdropLayer => ({
    paint: (image, plan) => events.push({ layer: index, paint: String(image.source), plan }),
    fade: (opacity, duration, onTop) =>
      events.push({ layer: index, fade: opacity, duration, onTop }),
  });
  const size = { width: 1920, height: 1080 };
  const surface: BackdropSurface = {
    layers: [layer(0), layer(1)],
    size: () => size,
    setDim: (dim) => dims.push(dim),
    onResize(listener) {
      resize = listener;
      return () => {
        resize = null;
      };
    },
    remove() {
      removed = true;
    },
  };
  const pending = new Map<string, { resolve: (ok: boolean) => void; signal: AbortSignal }>();
  const load: ImageLoader = (url, signal) =>
    new Promise<BackdropImage | null>((resolve) => {
      pending.set(url, {
        signal,
        resolve: (ok) =>
          resolve(
            ok ? { source: url as unknown as CanvasImageSource, width: 160, height: 90 } : null,
          ),
      });
    });
  const backdrop = startBackdrop(surface, settings, load);
  /** Finishes loading `url` and lets the backdrop react. */
  async function finish(url: string, ok = true): Promise<void> {
    pending.get(url)!.resolve(ok);
    await nextTurn();
  }
  return {
    backdrop,
    events,
    dims,
    pending,
    finish,
    size,
    resize: () => resize?.(),
    get removed() {
      return removed;
    },
    get listening() {
      return resize !== null;
    },
  };
}

/** The events without their paint plans, for readable comparisons. */
const brief = (events: Event[]) =>
  events.map((event) =>
    'paint' in event
      ? `paint ${event.layer} ${event.paint}`
      : `fade ${event.layer} → ${event.fade} in ${event.duration}${event.onTop ? ' on top' : ''}`,
  );

describe('the backdrop', () => {
  it('starts dimmed as set, with no image', () => {
    const t = setup({ blur: 20, dim: 25 });
    expect(t.dims).toEqual([0.25]);
    expect(t.events).toEqual([]);
  });

  it('fades the first image in over 500 ms', async () => {
    const t = setup();
    t.backdrop.setImage('ord://one');
    expect(t.events).toEqual([]);
    await t.finish('ord://one');
    expect(brief(t.events)).toEqual([
      'fade 1 → 0 in 0 on top',
      'paint 1 ord://one',
      `fade 1 → 1 in ${FADE_IN_MS} on top`,
    ]);
    expect(FADE_IN_MS).toBe(500);
  });

  it('crossfades to the next image: the old one out over 250 ms', async () => {
    const t = setup();
    t.backdrop.setImage('ord://one');
    await t.finish('ord://one');
    t.events.length = 0;
    t.backdrop.setImage('ord://two');
    await t.finish('ord://two');
    expect(brief(t.events)).toEqual([
      'fade 0 → 0 in 0 on top',
      'paint 0 ord://two',
      `fade 0 → 1 in ${FADE_IN_MS} on top`,
      `fade 1 → 0 in ${FADE_OUT_MS}`,
    ]);
    expect(FADE_OUT_MS).toBe(250);
  });

  it('paints with the blur of its settings, scaled to the area', async () => {
    const t = setup({ blur: 36, dim: 45 });
    t.backdrop.setImage('ord://one');
    await t.finish('ord://one');
    const paint = t.events.find((event) => 'paint' in event) as { plan: PaintPlan };
    expect(paint.plan).toEqual(paintPlan(t.size, { width: 160, height: 90 }, 36));
  });

  it('shows only the last of several quick changes', async () => {
    const t = setup();
    t.backdrop.setImage('ord://one');
    t.backdrop.setImage('ord://two');
    t.backdrop.setImage('ord://three');
    expect(t.pending.get('ord://one')!.signal.aborted).toBe(true);
    expect(t.pending.get('ord://two')!.signal.aborted).toBe(true);
    await t.finish('ord://two');
    await t.finish('ord://one');
    expect(t.events).toEqual([]);
    await t.finish('ord://three');
    expect(brief(t.events)).toContain('paint 1 ord://three');
    expect(t.events.filter((event) => 'paint' in event)).toHaveLength(1);
  });

  it('keeps the image shown when asked for it again, cancelling a load in between', async () => {
    const t = setup();
    t.backdrop.setImage('ord://one');
    await t.finish('ord://one');
    t.events.length = 0;
    t.backdrop.setImage('ord://one');
    t.backdrop.setImage('ord://two');
    t.backdrop.setImage('ord://one');
    expect(t.pending.get('ord://two')!.signal.aborted).toBe(true);
    await t.finish('ord://two');
    expect(t.events).toEqual([]);
  });

  it('fades to the plain background for null', async () => {
    const t = setup();
    t.backdrop.setImage('ord://one');
    await t.finish('ord://one');
    t.events.length = 0;
    t.backdrop.setImage(null);
    expect(brief(t.events)).toEqual([`fade 1 → 0 in ${FADE_OUT_MS}`]);
    // And back to an image: it fades in on the other layer.
    t.events.length = 0;
    t.backdrop.setImage('ord://two');
    await t.finish('ord://two');
    expect(brief(t.events)).toEqual([
      'fade 0 → 0 in 0 on top',
      'paint 0 ord://two',
      `fade 0 → 1 in ${FADE_IN_MS} on top`,
    ]);
  });

  it('treats an image that fails to load as null', async () => {
    const t = setup();
    t.backdrop.setImage('ord://one');
    await t.finish('ord://one');
    t.events.length = 0;
    t.backdrop.setImage('ord://broken');
    await t.finish('ord://broken', false);
    expect(brief(t.events)).toEqual([`fade 1 → 0 in ${FADE_OUT_MS}`]);
  });

  it('does nothing for null when nothing is shown', () => {
    const t = setup();
    t.backdrop.setImage(null);
    expect(t.events).toEqual([]);
  });

  it('repaints the shown image when the blur changes, not when only the dim does', async () => {
    const t = setup({ blur: 36, dim: 45 });
    t.backdrop.setImage('ord://one');
    await t.finish('ord://one');
    t.events.length = 0;
    t.backdrop.setSettings({ blur: 36, dim: 70 });
    expect(t.dims).toEqual([0.45, 0.7]);
    expect(t.events).toEqual([]);
    t.backdrop.setSettings({ blur: 10, dim: 70 });
    expect(brief(t.events)).toEqual(['paint 1 ord://one']);
    const paint = t.events[0] as { plan: PaintPlan };
    expect(paint.plan.width).toBe(paintPlan(t.size, { width: 160, height: 90 }, 10).width);
  });

  it('repaints at the new size when the area is resized', async () => {
    const t = setup();
    t.resize();
    expect(t.events).toEqual([]);
    t.backdrop.setImage('ord://one');
    await t.finish('ord://one');
    t.events.length = 0;
    t.size.width = 1280;
    t.size.height = 720;
    t.resize();
    expect(brief(t.events)).toEqual(['paint 1 ord://one']);
    const paint = t.events[0] as { plan: PaintPlan };
    expect(paint.plan).toEqual(paintPlan(t.size, { width: 160, height: 90 }, 36));
  });

  it('stops everything when disposed', async () => {
    const t = setup();
    t.backdrop.setImage('ord://one');
    t.backdrop.dispose();
    expect(t.removed).toBe(true);
    expect(t.listening).toBe(false);
    expect(t.pending.get('ord://one')!.signal.aborted).toBe(true);
    await t.finish('ord://one');
    t.backdrop.setImage('ord://two');
    t.backdrop.setSettings({ blur: 1, dim: 1 });
    expect(t.events).toEqual([]);
    expect(t.pending.has('ord://two')).toBe(false);
    expect(t.dims).toEqual([0.45]);
  });
});

describe('positionHost', () => {
  /** A stand-in host whose computed `position` is `computed` while its inline one is unset. */
  function fakeHost(inline: string, computed: string): HTMLElement {
    const style = { position: inline };
    const view = { getComputedStyle: () => ({ position: style.position || computed }) };
    return { style, ownerDocument: { defaultView: view } } as unknown as HTMLElement;
  }

  it('makes a static host relative and puts the previous inline value back', () => {
    const host = fakeHost('', 'static');
    const undo = positionHost(host);
    expect(host.style.position).toBe('relative');
    undo();
    expect(host.style.position).toBe('');

    const inlineStatic = fakeHost('static', 'static');
    const undoStatic = positionHost(inlineStatic);
    expect(inlineStatic.style.position).toBe('relative');
    undoStatic();
    expect(inlineStatic.style.position).toBe('static');
  });

  it('leaves a positioned host alone', () => {
    for (const [inline, computed] of [
      ['', 'absolute'],
      ['fixed', 'static'],
    ] as const) {
      const host = fakeHost(inline, computed);
      positionHost(host)();
      expect(host.style.position).toBe(inline);
    }
  });

  it('keeps a position set by someone else after it', () => {
    const host = fakeHost('', 'static');
    const undo = positionHost(host);
    host.style.position = 'sticky';
    undo();
    expect(host.style.position).toBe('sticky');
  });
});
